"""Synthetic full Chat component flow through ASGI, HTTP boundaries and real Mongo rs0."""

import json
import time
from datetime import UTC, datetime, timedelta

import httpx
import pytest

from app.ai.llm.schemas import LLMResponse
from app.ai.pipeline import AIPipeline
from app.ai.retrieval.client import RetrievalClient
from app.api.controllers.chat_controller import get_chat_service
from app.core.config import Settings, get_settings
from app.dependencies import (
    get_course_chat_context,
    get_delegation_issue_context,
    get_uow,
)
from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.auth_actor_delegation.client import AuthActorDelegationClient
from app.integrations.auth_actor_delegation.context import DelegationIssueContext
from app.integrations.retrieval_service.http_client import RetrievalServiceHttpClient
from app.main import app, create_app
from app.services.chat_service import ChatService
from app.services.errors import ProviderRateLimitError

TENANT = "b" * 24
ACTOR = "a" * 24
COURSE = "c" * 24
REFERENCE = "ad1_" + "x" * 43
RETRIEVAL_SERVICE_TOKEN = "r" * 40


class SyntheticLLM:
    def __init__(self, events):
        self.calls = 0
        self.last_request = None
        self.events = events

    async def generate(self, request):
        self.calls += 1
        self.last_request = request
        self.events.append("llm")
        return LLMResponse(
            content="Course deadline is December 20 [1].", model="synthetic-model"
        )


class SyntheticFinalAuthorityVerifier:
    def __init__(self, events):
        self.events = events
        self.sources = ()

    async def verify_current_sources(
        self, *, context, delegation_context, sources, deadline
    ):
        self.events.append("final_authority")
        self.sources = tuple(sources)
        assert context.tenant_id == TENANT
        assert context.user_id == ACTOR
        assert context.course_id == COURSE
        assert delegation_context.session_cookie == "tokenAdmin=synthetic-session"
        assert deadline > time.monotonic()
        return True


@pytest.mark.asyncio
@pytest.mark.parametrize("revoke_status", [200, 503], ids=["revoke-ok", "revoke-fails"])
@pytest.mark.parametrize(
    "retrieval_scenario",
    ["candidate", "empty", "denied", "unavailable", "malformed", "timeout"],
    ids=[
        "candidate",
        "valid-empty",
        "access-denied",
        "retrieval-unavailable",
        "malformed-response",
        "read-timeout",
    ],
)
async def test_public_chat_to_synthetic_upstreams_and_real_mongo(
    mongo_uow, revoke_status, retrieval_scenario, caplog, monkeypatch
):
    seen = {"auth_issue": 0, "auth_revoke": 0, "retrieval": 0}
    events = []

    async def auth_handler(request):
        if request.url.path.endswith("/revoke"):
            seen["auth_revoke"] += 1
            events.append("revoke")
            assert request.headers["x-actor-delegation"] == REFERENCE
            assert "cookie" not in request.headers
            if revoke_status != 200:
                return httpx.Response(
                    revoke_status,
                    json={"error": {"errorCode": "AUTH_DEPENDENCY_UNAVAILABLE"}},
                )
            return httpx.Response(
                200, json={"successful": True, "data": {"revoked": True}, "error": None}
            )
        seen["auth_issue"] += 1
        events.append("issue")
        assert request.headers["cookie"] == "tokenAdmin=synthetic-session"
        assert request.headers["x-csrf-token"] == "synthetic-csrf"
        assert json.loads(request.content) == {
            "tenantId": TENANT,
            "courseId": COURSE,
            "action": "chat:ask",
        }
        return httpx.Response(
            201,
            json={
                "successful": True,
                "error": None,
                "data": {
                    "tenantId": TENANT,
                    "courseId": COURSE,
                    "action": "chat:ask",
                    "actorDelegation": REFERENCE,
                    "actorId": ACTOR,
                    "audiences": ["retrieval", "document"],
                    "expiresAt": (
                        datetime.now(UTC) + timedelta(seconds=60)
                    ).isoformat(),
                },
            },
        )

    async def retrieval_handler(request):
        seen["retrieval"] += 1
        events.append("retrieval")
        assert request.headers["x-actor-delegation"] == REFERENCE
        assert request.headers["authorization"] == f"Bearer {RETRIEVAL_SERVICE_TOKEN}"
        assert "cookie" not in request.headers and "x-csrf-token" not in request.headers
        body = json.loads(request.content)
        assert body["scope"] == "course_only" and body["action"] == "chat:ask"
        assert (
            body["candidate_k"] == 20
            and body["final_k"] == 8
            and body["pipeline_variant"] == "A"
        )
        if retrieval_scenario == "unavailable":
            return httpx.Response(503, content=b"secret retrieval failure")
        if retrieval_scenario == "denied":
            return httpx.Response(403, content=b"secret access denial")
        if retrieval_scenario == "malformed":
            return httpx.Response(200, content=b"secret malformed response")
        if retrieval_scenario == "timeout":
            raise httpx.ReadTimeout("secret retrieval timeout")
        candidates = []
        if retrieval_scenario == "candidate":
            candidates = [
                {
                    "evidence_id": "evidence-1",
                    "chunk_id": "chunk-actual",
                    "document_id": "document-1",
                    "document_version": 2,
                    "document_name": "Course guide",
                    "page_from": 4,
                    "page_to": 5,
                    "text": "Course deadline is December 20.",
                    "retrieval_score": 0.2,
                    "rank": 1,
                }
            ]
        return httpx.Response(
            200,
            json={
                "successful": True,
                "error": None,
                "data": {
                    "request_id": body["request_id"],
                    "pipeline_variant": "A",
                    "retriever_version": "retriever-v1",
                    "index_version": "index-v1",
                    "embedding_model_version": "embedding-v1",
                    "candidates": candidates,
                },
            },
        )

    auth_http = httpx.AsyncClient(
        base_url="http://auth.test", transport=httpx.MockTransport(auth_handler)
    )
    retrieval_http = httpx.AsyncClient(
        base_url="http://retrieval.test",
        transport=httpx.MockTransport(retrieval_handler),
    )
    auth_client = AuthActorDelegationClient(
        "http://auth.test", "chat-service-only", auth_http
    )
    retrieval_client = RetrievalServiceHttpClient(
        "http://retrieval.test",
        client=retrieval_http,
        service_token=RETRIEVAL_SERVICE_TOKEN,
    )
    previous_state = {
        name: getattr(app.state, name, None)
        for name in (
            "auth_actor_delegation_client",
            "retrieval_client",
            "llm_provider",
            "final_authority_verifier",
        )
    }
    app.state.auth_actor_delegation_client = auth_client
    retrieval_app_client = RetrievalClient(
        base_url="http://retrieval.test",
        http_client=retrieval_client,
        service_token=RETRIEVAL_SERVICE_TOKEN,
    )
    app.state.retrieval_client = retrieval_app_client
    llm = SyntheticLLM(events)
    app.state.llm_provider = llm
    final_verifier = SyntheticFinalAuthorityVerifier(events)
    app.state.final_authority_verifier = final_verifier
    # This test covers the opt-in exact-source verification path.
    base_settings = getattr(app.state, "settings", None) or get_settings()
    monkeypatch.setattr(
        app.state,
        "settings",
        base_settings.model_copy(update={"CHAT_REQUIRE_FINAL_AUTHORITY": True}),
        raising=False,
    )

    def context(course_id: str):
        return TenantContext(TENANT, ACTOR, course_id, "synthetic-request")

    app.dependency_overrides[get_course_chat_context] = lambda course_id: context(
        course_id
    )
    app.dependency_overrides[get_delegation_issue_context] = lambda course_id: (
        DelegationIssueContext(
            TENANT,
            course_id,
            ACTOR,
            "synthetic-request",
            "tokenAdmin=synthetic-session",
            "synthetic-csrf",
        )
    )
    app.dependency_overrides[get_uow] = lambda: mongo_uow
    app.dependency_overrides.pop(get_chat_service, None)
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://chat.test"
        ) as client:
            response = await client.post(
                f"/api/v1/courses/{COURSE}/chat",
                json={"question": "When is the deadline?"},
                headers={
                    "X-Tenant-Id": TENANT,
                    "Cookie": "tokenAdmin=synthetic-session",
                    "Origin": "http://localhost:3000",
                    "X-CSRF-Token": "synthetic-csrf",
                },
            )
        assert seen == {"auth_issue": 1, "auth_revoke": 1, "retrieval": 1}
        expected_events = ["issue", "retrieval", "revoke"]
        if revoke_status == 200 and retrieval_scenario == "candidate":
            expected_events.extend(["llm", "final_authority"])
        elif revoke_status == 200 and retrieval_scenario == "empty":
            expected_events.append("llm")
        assert events == expected_events
        if revoke_status == 200 and retrieval_scenario == "candidate":
            assert response.status_code == 200, response.text
            body = response.json()
            assert body["status"] == "answered"
            assert len(final_verifier.sources) == 1
            assert final_verifier.sources[0].document_id == "document-1"
            assert final_verifier.sources[0].document_version == 2
            assert (
                body["citations"][0]["chunk_id"] == "evidence-1"
            )  # stable public alias
            assert llm.calls == 1
            assert REFERENCE not in response.text
            assert "synthetic-session" not in response.text
            assert "synthetic-csrf" not in response.text
            assert "chat-service-only" not in response.text
            assert RETRIEVAL_SERVICE_TOKEN not in response.text
            assert REFERENCE not in repr(llm.last_request)
            assert "synthetic-session" not in repr(llm.last_request)
            assert "synthetic-csrf" not in repr(llm.last_request)
            assert "chat-service-only" not in repr(llm.last_request)
            assert RETRIEVAL_SERVICE_TOKEN not in repr(llm.last_request)
            assert REFERENCE not in caplog.text
            assert "synthetic-session" not in caplog.text
            assert "synthetic-csrf" not in caplog.text
            assert "chat-service-only" not in caplog.text
            assert RETRIEVAL_SERVICE_TOKEN not in caplog.text
            message = await mongo_uow.messages.get_by_id(
                body["message_id"], TENANT, ACTOR
            )
            assert message.request_id
            assert message.retrieval_provenance.pipeline_variant == "A"
            assert message.retrieval_provenance.retriever_version == "retriever-v1"
            assert message.retrieval_provenance.index_version == "index-v1"
            assert (
                message.retrieval_provenance.embedding_model_version == "embedding-v1"
            )
            assert message.citations[0].evidence_id == "evidence-1"
            assert message.citations[0].chunk_id == "chunk-actual"
            assert message.citations[0].document_id == "document-1"
            assert message.citations[0].document_name == "Course guide"
            assert message.citations[0].document_version == 2
            assert message.citations[0].page_from == 4
            assert message.citations[0].page_to == 5
            assert message.citations[0].rank == 1
            assert message.citations[0].retrieval_score == 0.2
            for collection in await mongo_uow.database.list_collection_names():
                async for record in mongo_uow.database[collection].find({}):
                    serialized = json.dumps(record, default=str)
                    for sentinel in (
                        REFERENCE,
                        "synthetic-session",
                        "synthetic-csrf",
                        "chat-service-only",
                        RETRIEVAL_SERVICE_TOKEN,
                    ):
                        assert sentinel not in serialized
        elif revoke_status == 200 and retrieval_scenario == "empty":
            assert response.status_code == 200, response.text
            body = response.json()
            assert body["status"] == "insufficient_evidence"
            assert body["citations"] == []
            # Only the conversation call runs; its cited reply is not accepted.
            assert llm.calls == 1
            message = await mongo_uow.messages.get_by_id(
                body["message_id"], TENANT, ACTOR
            )
            assert message.retrieval_provenance.index_version == "index-v1"
            assert message.citations == []
        else:
            if retrieval_scenario == "denied":
                assert response.status_code == 403
                assert response.json()["error"]["code"] == "COURSE_ACCESS_DENIED"
            elif retrieval_scenario == "unavailable":
                assert response.status_code == 503
                assert (
                    response.json()["error"]["code"] == "RETRIEVAL_SERVICE_UNAVAILABLE"
                )
            elif retrieval_scenario == "malformed":
                assert response.status_code == 502
                assert response.json()["error"]["code"] == "RETRIEVAL_INVALID_RESPONSE"
            elif retrieval_scenario == "timeout":
                assert response.status_code == 504
                assert response.json()["error"]["code"] == "RETRIEVAL_TIMEOUT"
            else:
                assert response.status_code == 503
                assert response.json()["error"]["code"] == "AUTH_DEPENDENCY_FAILURE"
            assert llm.calls == 0
            for collection in await mongo_uow.database.list_collection_names():
                expected = 1 if collection == "chat_operations" else 0
                assert (
                    await mongo_uow.database[collection].count_documents({}) == expected
                )
            failed_operation = await mongo_uow.database["chat_operations"].find_one({})
            if failed_operation is not None:
                assert failed_operation["state"] == "FAILED_SAFE_TO_RETRY"
                assert "question" not in failed_operation
    finally:
        app.dependency_overrides.clear()
        for name, value in previous_state.items():
            setattr(app.state, name, value)
        await auth_client.close()
        await retrieval_app_client.close()


@pytest.mark.asyncio
async def test_default_lifespan_wires_auth_and_retrieval_for_public_route(
    mongo_uow, monkeypatch
):
    """Exercise app-owned Auth/Retrieval clients with a synthetic Tenant boundary."""
    from app import main

    events = []
    token = "c" * 40
    retrieval_token = "r" * 40
    settings = Settings(
        AUTH_SERVICE_URL="http://auth.test",
        CHAT_SERVICE_TOKEN=token,
        CHAT_TO_RETRIEVAL_SERVICE_TOKEN=retrieval_token,
        RETRIEVAL_SERVICE_URL="http://retrieval.test",
        TENANT_SERVICE_URL="http://tenant.test",
        TENANT_AUTHORIZATION_TIMEOUT_SECONDS=2.0,
        CORS_ORIGINS=["http://localhost:3000"],
    )

    async def auth_handler(request):
        events.append("issue" if not request.url.path.endswith("/revoke") else "revoke")
        assert request.headers["authorization"] == f"Bearer {token}"
        if request.url.path.endswith("/revoke"):
            assert request.headers["x-actor-delegation"] == REFERENCE
            assert "cookie" not in request.headers
            return httpx.Response(
                200, json={"successful": True, "data": {"revoked": True}, "error": None}
            )
        assert request.headers["cookie"] == "tokenAdmin=synthetic-session"
        assert request.headers["x-csrf-token"] == "synthetic-csrf"
        return httpx.Response(
            201,
            json={
                "successful": True,
                "error": None,
                "data": {
                    "tenantId": TENANT,
                    "courseId": COURSE,
                    "action": "chat:ask",
                    "actorDelegation": REFERENCE,
                    "actorId": ACTOR,
                    "audiences": ["retrieval", "document"],
                    "expiresAt": (
                        datetime.now(UTC) + timedelta(seconds=60)
                    ).isoformat(),
                },
            },
        )

    async def retrieval_handler(request):
        events.append("retrieval")
        assert request.headers["authorization"] == f"Bearer {retrieval_token}"
        assert request.headers["x-actor-delegation"] == REFERENCE
        assert "cookie" not in request.headers and "x-csrf-token" not in request.headers
        payload = json.loads(request.content)
        return httpx.Response(
            200,
            json={
                "successful": True,
                "error": None,
                "data": {
                    "request_id": payload["request_id"],
                    "pipeline_variant": "A",
                    "retriever_version": "synthetic",
                    "index_version": "synthetic",
                    "embedding_model_version": "synthetic",
                    "candidates": [],
                },
            },
        )

    original_async_client = httpx.AsyncClient

    def app_http_client(*args, **kwargs):
        base_url = str(kwargs.get("base_url", "")).rstrip("/")
        handler = {
            "http://auth.test": auth_handler,
            "http://retrieval.test": retrieval_handler,
        }.get(base_url)
        if handler is not None:
            kwargs["transport"] = httpx.MockTransport(handler)
        return original_async_client(*args, **kwargs)

    monkeypatch.setattr(main, "initialize_database", lambda: _completed())
    monkeypatch.setattr(main, "close_database", lambda: _completed())
    monkeypatch.setattr(main.httpx, "AsyncClient", app_http_client)
    configured_app = create_app(settings)
    configured_app.dependency_overrides[get_course_chat_context] = lambda course_id: (
        TenantContext(TENANT, ACTOR, course_id, "synthetic-request")
    )
    configured_app.dependency_overrides[get_delegation_issue_context] = (
        lambda course_id: DelegationIssueContext(
            TENANT,
            course_id,
            ACTOR,
            "synthetic-request",
            "tokenAdmin=synthetic-session",
            "synthetic-csrf",
        )
    )
    configured_app.dependency_overrides[get_uow] = lambda: mongo_uow
    async with configured_app.router.lifespan_context(configured_app):
        assert isinstance(
            configured_app.state.auth_actor_delegation_client, AuthActorDelegationClient
        )
        assert isinstance(configured_app.state.retrieval_client, RetrievalClient)
        assert (
            configured_app.state.retrieval_client.service_http_client._token
            == retrieval_token
        )
        configured_app.state.llm_provider = SyntheticLLM(events)
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=configured_app),
            base_url="http://chat.test",
        ) as client:
            response = await client.post(
                f"/api/v1/courses/{COURSE}/chat",
                json={"question": "When is the deadline?"},
                headers={
                    "X-Tenant-Id": TENANT,
                    "Cookie": "tokenAdmin=synthetic-session",
                    "Origin": "http://localhost:3000",
                    "X-CSRF-Token": "synthetic-csrf",
                },
            )

    assert events == ["issue", "retrieval", "revoke", "llm"]
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "insufficient_evidence"
    assert configured_app.state.auth_actor_delegation_client is None
    assert configured_app.state.retrieval_client is None


@pytest.mark.asyncio
@pytest.mark.parametrize("llm_available", [True, False])
async def test_greeting_completes_the_durable_operation(mongo_uow, llm_available):
    class ChattyLLM:
        async def generate(self, request):
            if not llm_available:
                raise ProviderRateLimitError()
            return LLMResponse(content="Chào bạn!", model="synthetic-model")

    service = ChatService(
        pipeline=AIPipeline(llm_provider=ChattyLLM(), conversation_enabled=True),
        uow=mongo_uow,
    )
    result = await service.answer_question(
        TenantContext(TENANT, ACTOR, COURSE, "synthetic-request"), "hello"
    )
    assert result.status == "conversational"
    message = await mongo_uow.messages.get_by_id(result.message_id, TENANT, ACTOR)
    assert (message.status, message.refused) == ("conversational", False)
    assert message.citations == []
    operation = await mongo_uow.database["chat_operations"].find_one({})
    assert operation["state"] == "COMPLETED"
    usage = await mongo_uow.database["inference_usage"].find_one({})
    assert usage["usageStatus"] == ("not_returned" if llm_available else "unknown")


async def _completed():
    return None
