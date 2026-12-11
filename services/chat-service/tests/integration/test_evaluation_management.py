"""Actual Mongo replica-set/API/pipeline tests. Fake only external authority/model I/O."""

import asyncio
import json
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from uuid import uuid4

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from pydantic import SecretStr

from app.ai.llm.schemas import LLMResponse
from app.ai.retrieval.result import RetrievalBatch
from app.api.controllers import evaluation_controller as controller
from app.api.error_handlers import register_error_handlers
from app.core.exceptions import ConflictException, QuotaExceededException
from app.dependencies import get_uow
from app.domain.value_objects.evidence import Evidence
from app.integrations.auth_actor_delegation.context import OpaqueActorDelegation
from app.integrations.database.unit_of_work import UnitOfWork
from app.repositories.mongodb.evaluation_repository import EvaluationRepository, now
from app.schemas.evaluation import CreateSet
from scripts.evaluation_migrate import ensure_evaluation_indexes

TENANT, COURSE, ACTOR = "a" * 24, "b" * 24, "c" * 24
TEXT = "Học viên cần nộp bài trước ngày 15 tháng 12."


def body(**kwargs):
    return {
        "name": "Kiểm tra môn học",
        "courseId": COURSE,
        "questions": [
            {
                "question": "Hạn nộp bài là khi nào?",
                "referenceAnswer": TEXT,
                "answerable": True,
                "evidence": "Quy định.pdf, trang 2",
                "expectedSources": [{"documentId": "doc1", "chunkId": "chunk1"}],
            }
        ],
        **kwargs,
    }


@pytest_asyncio.fixture
async def evaluation(mongo_uow, monkeypatch):
    await ensure_evaluation_indexes(mongo_uow.database)
    state = SimpleNamespace(
        allowed=True,
        changed=False,
        llm_calls=0,
        retrieval_calls=0,
        revoked=0,
        delay=False,
        entered=asyncio.Event(),
        release=asyncio.Event(),
        role="lecturer",
        fail_model=False,
        no_evidence=False,
    )

    def authorize(request):
        data = json.loads(request.content)
        assert request.headers["authorization"].startswith("Bearer ")
        assert request.headers["cookie"] == "tokenAdmin=fixture"
        if data["action"] == "evaluation:write":
            assert request.headers["origin"] == "https://web.test"
            assert request.headers["x-csrf-token"] == "csrf-fixture"
        if not state.allowed:
            return httpx.Response(
                403, json={"code": "error", "reasonCode": "ACCESS_DENIED"}
            )
        return httpx.Response(
            200,
            json={
                "code": "success",
                "data": {
                    "tenantId": data["tenantId"],
                    "actorId": ACTOR,
                    "role": state.role,
                    "action": data["action"],
                    "scopeFingerprint": "d" * 64,
                    "courses": [{"id": COURSE, "name": "Môn học", "code": "C01"}],
                },
            },
        )

    original_client = httpx.AsyncClient
    from app.services import evaluation_authorization

    monkeypatch.setattr(
        evaluation_authorization.httpx,
        "AsyncClient",
        lambda **kw: original_client(transport=httpx.MockTransport(authorize), **kw),
    )

    class Auth:
        async def issue(self, context):
            assert context.actor_user_id == ACTOR
            return OpaqueActorDelegation("ad1_" + "x" * 43), datetime.now(
                UTC
            ) + timedelta(seconds=60)

        async def revoke(self, _):
            state.revoked += 1

    class Retrieval:
        async def retrieve(self, search, _):
            state.retrieval_calls += 1
            assert (
                search.tenant_id == TENANT
                and search.course_id == COURSE
                and search.actor_user_id == ACTOR
            )
            evidence = Evidence(
                evidence_id="e1",
                chunk_id="chunk1",
                document_id="doc1",
                document_name="Quy định.pdf",
                document_version=1,
                text=TEXT,
                source_type="official",
                page_from=2,
                page_to=2,
                rank=1,
                retrieval_score=0.9,
            )
            return RetrievalBatch(
                search.request_id,
                "A",
                "real-adapter-fixture",
                "index-v1",
                "embed-v1",
                () if state.no_evidence else (evidence,),
            )

    class LLM:
        async def generate(self, _):
            state.llm_calls += 1
            state.entered.set()
            if state.delay:
                await state.release.wait()
            if state.changed:
                state.allowed = False
            if state.fail_model:
                from app.services.errors import ProviderTimeoutError

                raise ProviderTimeoutError()
            return LLMResponse(
                content=TEXT + " [1]",
                model="fixture-model",
                prompt_tokens=30,
                completion_tokens=20,
                total_tokens=50,
            )

    class Tenant:
        async def check_course(self, **kwargs):
            assert kwargs["action"] == "chat:ask" and kwargs["course_id"] == COURSE
            return SimpleNamespace(
                data=SimpleNamespace(user_id=ACTOR, tenant_id=TENANT)
            )

    app = FastAPI()
    register_error_handlers(app)
    app.include_router(controller.router)
    app.state.settings = SimpleNamespace(
        EVALUATION_MANAGEMENT_ENABLED=True,
        EVALUATION_DAILY_CASE_LIMIT=100,
        TENANT_SERVICE_URL="http://tenant.test",
        CHAT_SERVICE_TOKEN=SecretStr("evaluation-fixture-service-token-32-chars"),
        CORS_ORIGINS=["https://web.test"],
    )
    app.state.llm_provider, app.state.retrieval_client = LLM(), Retrieval()
    app.state.auth_actor_delegation_client, app.state.tenant_authorization_client = (
        Auth(),
        Tenant(),
    )

    # Each HTTP request owns a UoW; concurrent requests must never share a transaction.
    async def scoped_uow():
        uow = UnitOfWork(mongo_uow.client, mongo_uow.database)
        try:
            yield uow
        finally:
            await uow.close()

    app.dependency_overrides[get_uow] = scoped_uow
    async with original_client(
        transport=httpx.ASGITransport(app=app),
        base_url="https://web.test",
        headers={
            "Cookie": "tokenAdmin=fixture",
            "X-Tenant-Id": TENANT,
            "Origin": "https://web.test",
            "X-CSRF-Token": "csrf-fixture",
        },
    ) as client:
        yield client, state, mongo_uow, app


async def create_and_start(client, payload=None):
    root = f"/api/v1/tenants/{TENANT}"
    created = await client.post(
        root + "/evaluation-sets",
        json=payload or body(),
        headers={"Idempotency-Key": uuid4().hex},
    )
    assert created.status_code == 201, created.text
    item = created.json()["data"]
    started = await client.post(
        root + f"/evaluation-sets/{item['id']}/runs",
        json={"setRevision": 1},
        headers={"Idempotency-Key": uuid4().hex},
    )
    assert started.status_code == 202, started.text
    return root, item, started.json()["data"]


@pytest.mark.asyncio
async def test_live_pipeline_progress_history_and_exports(evaluation):
    client, state, uow, _ = evaluation
    root, item, run = await create_and_start(client)
    assert run["status"] == "queued" and run["progress"] == 0 and state.llm_calls == 0
    completed = await client.post(
        root + f"/evaluation-runs/{run['id']}/advance", json={"expectedIndex": 0}
    )
    assert completed.status_code == 200, completed.text
    result = completed.json()["data"]
    assert result["status"] == "completed" and result["progress"] == 100
    assert result["summary"]["values"] == {
        "recall": 100.0,
        "answerQuality": 100.0,
        "citationAccuracy": 100.0,
        "refusalAccuracy": 100.0,
    }
    assert state.llm_calls == state.retrieval_calls == state.revoked == 1
    replay = await client.post(
        root + f"/evaluation-runs/{run['id']}/advance", json={"expectedIndex": 0}
    )
    assert replay.status_code == 200 and state.llm_calls == 1
    for format in ["csv", "json"]:
        exported = await client.get(
            root + f"/evaluation-runs/{run['id']}/export?format={format}"
        )
        assert (
            exported.status_code == 200
            and "attachment" in exported.headers["content-disposition"]
        )
        assert exported.headers["cache-control"] == "no-store"
        assert "tokenAdmin" not in exported.text and "ad1_" not in exported.text
    history = await client.get(root + "/evaluation-runs?setId=" + item["id"])
    assert history.json()["data"]["total"] == 1
    raw = await uow.database["evaluation_runs"].find_one({"_id": run["id"]})
    assert "session_cookie" not in str(raw) and "tokenAdmin" not in str(raw)


@pytest.mark.asyncio
async def test_crud_revision_idempotency_snapshot_and_scoped_pagination(evaluation):
    client, _, _, _ = evaluation
    root, item, run = await create_and_start(client)
    payload = {"revision": 1, "name": "Bộ đã sửa", "questions": []}
    updated = await client.put(root + "/evaluation-sets/" + item["id"], json=payload)
    assert updated.status_code == 200 and updated.json()["data"]["revision"] == 2
    assert (
        await client.put(root + "/evaluation-sets/" + item["id"], json=payload)
    ).status_code == 409
    assert (await client.get(root + f"/evaluation-runs/{run['id']}")).json()["data"][
        "cases"
    ][0]["question"]["referenceAnswer"] == TEXT
    assert (await client.get(root + "/evaluation-sets?q=.*")).json()["data"][
        "total"
    ] == 0
    assert (await client.get(root + "/evaluation-sets?pageSize=101")).status_code == 400
    assert (
        await client.delete(root + "/evaluation-sets/" + item["id"] + "?revision=2")
    ).status_code == 204
    assert (
        await client.get(root + "/evaluation-sets/" + item["id"])
    ).status_code == 404
    assert (await client.get(root + f"/evaluation-runs/{run['id']}")).status_code == 200


@pytest.mark.asyncio
async def test_role_origin_csrf_feature_gate_and_cross_tenant(evaluation):
    client, state, _, app = evaluation
    root, _, run = await create_and_start(client)
    path = root + f"/evaluation-runs/{run['id']}"
    for role in ["student", "platform_admin", []]:
        state.role = role
        assert (
            await client.get(path)
        ).status_code == 503  # forged upstream success is invalid, never authorized
    state.role = "lecturer"
    assert (
        await client.post(
            path + "/advance",
            json={"expectedIndex": 0},
            headers={"Origin": "https://wrong.test"},
        )
    ).status_code == 403
    assert (
        await client.post(
            path + "/advance", json={"expectedIndex": 0}, headers={"X-CSRF-Token": ""}
        )
    ).status_code == 403
    assert state.llm_calls == 0
    assert (await client.get(path.replace(TENANT, "f" * 24))).status_code == 400
    assert (
        await client.get(
            path.replace(TENANT, "f" * 24), headers={"X-Tenant-Id": "f" * 24}
        )
    ).status_code == 404
    state.allowed = False
    assert (await client.get(path + "/export")).status_code == 403
    app.state.settings.EVALUATION_MANAGEMENT_ENABLED = False
    disabled = await client.get(root + "/evaluation-sets")
    assert (
        disabled.status_code == 403
        and disabled.json()["error"]["errorCode"] == "FEATURE_DISABLED"
    )


@pytest.mark.asyncio
async def test_model_error_is_durable_unscored_and_not_retried(evaluation):
    client, state, _, _ = evaluation
    root, _, run = await create_and_start(client)
    state.fail_model = True
    failed = await client.post(
        root + f"/evaluation-runs/{run['id']}/advance", json={"expectedIndex": 0}
    )
    assert failed.status_code == 200, failed.text
    result = failed.json()["data"]
    assert (
        result["status"] == "completed_with_errors"
        and result["summary"]["technicalErrors"] == 1
    )
    assert result["cases"][0]["errorCode"] == "LLM_UPSTREAM_TIMEOUT"
    assert all(value is None for value in result["summary"]["values"].values())
    await client.post(
        root + f"/evaluation-runs/{run['id']}/advance", json={"expectedIndex": 0}
    )
    assert state.llm_calls == 1


@pytest.mark.asyncio
async def test_real_pipeline_refusal_and_missing_judgments_are_honest(evaluation):
    client, state, _, _ = evaluation
    payload = body()
    payload["questions"][0].update(answerable=False, expectedSources=[])
    root, _, run = await create_and_start(client, payload)
    state.no_evidence = True
    completed = await client.post(
        root + f"/evaluation-runs/{run['id']}/advance", json={"expectedIndex": 0}
    )
    assert completed.status_code == 200, completed.text
    summary = completed.json()["data"]["summary"]
    assert summary["values"]["refusalAccuracy"] == 100.0
    assert (
        summary["values"]["recall"] is None
        and summary["values"]["answerQuality"] is None
    )
    assert state.llm_calls == 0 and state.revoked == 1


@pytest.mark.asyncio
async def test_revocation_after_generation_does_not_persist_answer(evaluation):
    client, state, uow, _ = evaluation
    root, _, run = await create_and_start(client)
    state.changed = True
    assert (
        await client.post(
            root + f"/evaluation-runs/{run['id']}/advance", json={"expectedIndex": 0}
        )
    ).status_code == 403
    raw = await uow.database["evaluation_runs"].find_one({"_id": run["id"]})
    assert raw["cases"][0]["status"] == "error" and raw["cases"][0]["answer"] is None


@pytest.mark.asyncio
async def test_cancel_fences_late_model_result(evaluation):
    client, state, uow, _ = evaluation
    root, _, run = await create_and_start(client)
    state.delay = True
    task = asyncio.create_task(
        client.post(
            root + f"/evaluation-runs/{run['id']}/advance", json={"expectedIndex": 0}
        )
    )
    await asyncio.wait_for(state.entered.wait(), 5)
    cancelled = await client.post(root + f"/evaluation-runs/{run['id']}/cancel")
    assert (
        cancelled.status_code == 200
        and cancelled.json()["data"]["status"] == "cancelled"
    )
    state.release.set()
    assert (await task).status_code == 200
    raw = await uow.database["evaluation_runs"].find_one({"_id": run["id"]})
    assert raw["status"] == "cancelled" and raw["cases"][0]["status"] == "pending"


@pytest.mark.asyncio
async def test_native_races_budget_and_expired_lease_do_not_repeat_llm(mongo_uow):
    await ensure_evaluation_indexes(mongo_uow.database)
    repo = EvaluationRepository(mongo_uow)
    payload = CreateSet(**body())
    one = await repo.create_set(TENANT, ACTOR, payload, "create-key")
    assert (await repo.create_set(TENANT, ACTOR, payload, "create-key"))["_id"] == one[
        "_id"
    ]
    with pytest.raises(ConflictException):
        await repo.create_set(
            TENANT, ACTOR, CreateSet(**body(name="changed")), "create-key"
        )
    run = await repo.start(TENANT, ACTOR, one, 1, "run-key-1")
    assert (await repo.start(TENANT, ACTOR, one, 1, "run-key-1"))["_id"] == run["_id"]

    async def claim():
        async with UnitOfWork(mongo_uow.client, mongo_uow.database) as isolated:
            try:
                return await EvaluationRepository(isolated).claim(
                    TENANT, run["_id"], 0, 1
                )
            except ConflictException:
                return None

    results = await asyncio.gather(claim(), claim())
    assert sum(r is not None and r[1] is not None for r in results) == 1
    await repo.runs.update_one(
        {"_id": run["_id"]}, {"$set": {"leaseUntil": now() - timedelta(seconds=1)}}
    )
    recovered, token = await repo.claim(TENANT, run["_id"], 0, 1)
    assert token is None and recovered["cases"][0]["errorCode"] == "CASE_INTERRUPTED"
    late = {"status": "answered", "answer": "must not be saved"}
    old_token = next(r[1] for r in results if r)
    assert (await repo.finish(TENANT, run["_id"], old_token, late))["cases"][0][
        "status"
    ] == "error"
    another = await repo.start(TENANT, ACTOR, one, 1, "run-key-2")
    with pytest.raises(QuotaExceededException):
        await repo.claim(TENANT, another["_id"], 0, 1)


@pytest.mark.asyncio
async def test_history_projects_large_snapshots_before_mongo_facet_limit(mongo_uow):
    """A legal page can exceed16MiB if full answers are included inside $facet."""
    await ensure_evaluation_indexes(mongo_uow.database)
    cases = [
        {
            "question": {
                "id": "evq-" + uuid4().hex,
                "question": "q" * 4000,
                "referenceAnswer": "r" * 8000,
                "evidence": "",
                "answerable": True,
                "expectedSources": [],
            },
            "status": "answered",
            "answer": "a" * 16000,
            "metrics": {
                "values": {
                    "recall": None,
                    "answerQuality": 80.0,
                    "citationAccuracy": None,
                    "refusalAccuracy": 100.0,
                },
                "reasons": {},
            },
        }
        for _ in range(50)
    ]
    rows = [
        {
            "_id": "evr-" + uuid4().hex + uuid4().hex,
            "tenantId": TENANT,
            "courseId": COURSE,
            "setId": "evs-" + "a" * 64,
            "setName": "Large history",
            "setRevision": 1,
            "status": "completed",
            "nextIndex": 50,
            "createdAt": now(),
            "updatedAt": now(),
            "cases": cases,
        }
        for _ in range(16)
    ]
    await mongo_uow.database["evaluation_runs"].insert_many(rows)
    page = await EvaluationRepository(mongo_uow).page("runs", TENANT, [COURSE], 1, 100)
    assert page["total"] == 16 and len(page["items"]) == 16
    assert all(
        "cases" not in item and item["summary"]["values"]["answerQuality"] == 80
        for item in page["items"]
    )
