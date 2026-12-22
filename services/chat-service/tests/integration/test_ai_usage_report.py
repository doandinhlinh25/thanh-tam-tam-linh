"""Real Mongo and HTTP boundary; mock only external Tenant authority."""

import hashlib
import json
from datetime import UTC, datetime, timedelta, timezone
from types import SimpleNamespace

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from pydantic import SecretStr

from app.api.controllers.ai_usage_controller import router
from app.api.error_handlers import register_error_handlers
from app.dependencies import get_uow
from app.services.ai_usage_report import UsageReportService
from scripts.ai_usage_migrate import ensure_usage_report_index

TENANT, OTHER, ACTOR, COURSE, HIDDEN = "a" * 24, "b" * 24, "c" * 24, "d" * 24, "e" * 24
ROOT = f"/api/v1/tenants/{TENANT}/ai-usage"
DATES = {"from": "2026-12-01", "to": "2026-12-04"}


@pytest_asyncio.fixture
async def reporting(mongo_uow, monkeypatch):
    await ensure_usage_report_index(mongo_uow.database)
    state = SimpleNamespace(
        role="tenant_admin",
        courses=[COURSE, HIDDEN],
        status=200,
        reason="ACCESS_DENIED",
        calls=0,
        change=False,
        malformed=False,
        wire_overrides={},
    )

    def authority(request):
        state.calls += 1
        payload = json.loads(request.content)
        assert payload["action"] == "usage:read"
        assert request.headers["cookie"] == "tokenAdmin=fixture"
        assert (
            request.headers["authorization"]
            == "Bearer " + "fixture-key-32-characters-long-enough"
        )
        if state.status != 200:
            return httpx.Response(
                state.status, json={"code": "error", "reasonCode": state.reason}
            )
        ids = sorted(
            state.courses[:1] if state.change and state.calls > 1 else state.courses
        )
        if payload.get("courseId"):
            ids = [
                identifier for identifier in ids if identifier == payload["courseId"]
            ]
            if not ids:
                return httpx.Response(
                    404, json={"code": "error", "reasonCode": "RESOURCE_NOT_FOUND"}
                )
        quota = None
        now = datetime.now(UTC)
        if state.role != "lecturer":
            quota = {
                "day": now.date().isoformat(),
                "limit": 100,
                "consumed": 7,
                "remaining": 93,
                "source": "tenant.daily_usage",
                "asOf": now.isoformat(),
            }
        data = {
            "actorId": ACTOR,
            "tenantId": TENANT,
            "role": state.role,
            "action": "usage:read",
            "courses": [
                {
                    "id": identifier,
                    "name": "Course " + identifier[0],
                    "code": identifier[0],
                }
                for identifier in ids
            ],
            "scopeFingerprint": hashlib.sha256(
                json.dumps(
                    [ACTOR, TENANT, state.role, ids], separators=(",", ":")
                ).encode()
            ).hexdigest(),
            "quota": quota,
        }
        if state.malformed:
            data.pop("quota")
        data.update(state.wire_overrides)
        return httpx.Response(200, json={"code": "success", "data": data})

    original_client = httpx.AsyncClient
    from app.services import ai_usage_scope

    monkeypatch.setattr(
        ai_usage_scope.httpx,
        "AsyncClient",
        lambda **kwargs: original_client(
            transport=httpx.MockTransport(authority), **kwargs
        ),
    )
    app = FastAPI()
    register_error_handlers(app)
    app.include_router(router)
    app.state.settings = SimpleNamespace(
        AI_USAGE_REPORTS_ENABLED=True,
        CHAT_TENANT_DAILY_REQUEST_LIMIT=10,
        CHAT_SERVICE_TOKEN=SecretStr("fixture-key-32-characters-long-enough"),
        TENANT_SERVICE_URL="http://tenant.test",
    )
    app.dependency_overrides[get_uow] = lambda: mongo_uow

    async def seed(
        identifier,
        *,
        tenant=TENANT,
        course=COURSE,
        at="2026-12-01T10:00:00+00:00",
        model="model-a",
        **extra,
    ):
        await mongo_uow.database["model_usage"].insert_one(
            {
                "_id": identifier,
                "tenantId": tenant,
                "courseId": course,
                "messageId": identifier,
                "ownerUserId": ACTOR,
                "model": model,
                "llmCalled": True,
                "promptTokens": 10,
                "completionTokens": 5,
                "totalTokens": 15,
                "createdAt": datetime.fromisoformat(at),
                **extra,
            }
        )

    async with original_client(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
        headers={"Cookie": "tokenAdmin=fixture", "X-Tenant-Id": TENANT},
    ) as client:
        yield client, state, seed, mongo_uow, app


@pytest.mark.asyncio
async def test_grouping_totals_filters_and_model_counts(reporting):
    client, _, seed, _, _ = reporting
    await seed("one")
    await seed("two", course=HIDDEN, model="model-b", at="2026-12-02T10:00:00+00:00")
    await seed("end", at="2026-12-04T00:00:00+00:00")
    await seed("foreign", tenant=OTHER)
    await seed("private", course=None)
    for grouping, count in [
        ("day", 2),
        ("course", 2),
        ("model", 2),
        ("day-course-model", 2),
    ]:
        result = await client.get(
            ROOT, params={**DATES, "groupBy": grouping, "pageSize": 1}
        )
        assert result.status_code == 200, result.text
        data = result.json()["data"]
        assert (
            data["totals"]["requestCount"] == 2 and data["totals"]["totalTokens"] == 30
        )
        assert data["totalGroups"] == count and len(data["items"]) == 1
        assert result.headers["cache-control"] == "no-store"
    filtered = (
        await client.get(ROOT, params={**DATES, "courseId": COURSE, "model": "model-a"})
    ).json()["data"]
    assert filtered["totals"]["requestCount"] == 1
    literal = (await client.get(ROOT, params={**DATES, "model": ".*"})).json()["data"]
    assert literal["totals"]["requestCount"] == 0


@pytest.mark.asyncio
async def test_quota_sources_are_distinct_current_and_not_course_model_filtered(
    reporting,
):
    client, _, seed, _, app = reporting
    now = datetime.now(UTC).isoformat()
    await seed("visible-today", at=now)
    await seed("hidden-private-today", at=now, course=None)
    await seed("foreign-today", at=now, tenant=OTHER)
    response = await client.get(
        ROOT, params={**DATES, "courseId": COURSE, "model": "absent"}
    )
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert data["totals"]["requestCount"] == 0
    quota = data["quota"]
    assert quota["chatRuntime"] == {
        "enabled": True,
        "limit": 10,
        "used": 2,
        "remaining": 8,
        "source": "chat.model_usage",
    }
    assert quota["tenantReservations"]["consumed"] == 7
    assert quota["tenantReservations"]["remaining"] == 93
    app.state.settings.CHAT_TENANT_DAILY_REQUEST_LIMIT = 0
    disabled = (await client.get(ROOT, params=DATES)).json()["data"]["quota"][
        "chatRuntime"
    ]
    assert disabled["enabled"] is False and disabled["remaining"] is None


@pytest.mark.asyncio
async def test_lecturer_scope_never_exposes_tenant_quota_and_revoked_scope_blocks_release(
    reporting,
):
    client, state, seed, _, _ = reporting
    state.role, state.courses = "lecturer", [COURSE]
    await seed("one")
    await seed("hidden", course=HIDDEN)
    data = (await client.get(ROOT, params=DATES)).json()["data"]
    assert data["totals"]["requestCount"] == 1 and data["quota"] is None
    assert (
        await client.get(ROOT, params={**DATES, "courseId": HIDDEN})
    ).status_code == 404
    state.role, state.courses, state.change, state.calls = (
        "tenant_admin",
        [COURSE, HIDDEN],
        True,
        0,
    )
    assert (await client.get(ROOT, params=DATES)).status_code == 409


@pytest.mark.asyncio
async def test_recorded_data_quality_is_explicit_and_does_not_fabricate_tokens(
    reporting,
):
    client, _, seed, _, _ = reporting
    await seed(
        "legacy",
        model=None,
        llmCalled=False,
        promptTokens=True,
        completionTokens=-1,
        totalTokens="bad",
    )
    await seed("good")
    data = (await client.get(ROOT, params={**DATES, "groupBy": "model"})).json()["data"]
    assert data["totals"]["requestCount"] == 2
    assert data["totals"]["llmCallCount"] == 1
    assert data["totals"]["totalTokens"] == 15
    assert data["totals"]["invalidTokenRecordCount"] == 1
    assert data["totals"]["modelUnavailableRequests"] == 1


@pytest.mark.parametrize(
    "query",
    [
        {"from": "2026-02-30"},
        {"from": "2026-12-04", "to": "2026-12-01"},
        {"from": "2026-01-01", "to": "2026-12-31"},
        {"groupBy": "user"},
        {"pageSize": 101},
        {"model": "bad\nmodel"},
        {"userId": ACTOR},
    ],
)
@pytest.mark.asyncio
async def test_invalid_query_rejected_before_authority(reporting, query):
    client, state, _, _, _ = reporting
    result = await client.get(ROOT, params={**DATES, **query})
    assert result.status_code == 400 and state.calls == 0


@pytest.mark.asyncio
async def test_auth_dependency_and_public_boundary_semantics(reporting):
    client, state, _, _, app = reporting
    assert (
        await client.get(ROOT, params=DATES, headers={"X-Tenant-Id": OTHER})
    ).status_code == 400
    assert (await client.get(ROOT + "?page=1&page=2")).status_code == 400
    for status, reason, expected in [
        (401, "SESSION_INVALID", 401),
        (401, "SERVICE_CREDENTIAL_INVALID", 503),
        (403, "ACCESS_DENIED", 403),
        (503, "AUTH_SERVICE_UNAVAILABLE", 503),
    ]:
        state.status, state.reason = status, reason
        assert (await client.get(ROOT, params=DATES)).status_code == expected
    state.status, state.malformed = 200, True
    assert (await client.get(ROOT, params=DATES)).status_code == 502
    app.state.settings.AI_USAGE_REPORTS_ENABLED = False
    assert (await client.get(ROOT, params=DATES)).status_code == 403


@pytest.mark.asyncio
async def test_late_membership_revocation_blocks_data(reporting, monkeypatch):
    client, state, seed, _, _ = reporting
    await seed("one")
    original = UsageReportService.read

    async def revoke(self, *args):
        result = await original(self, *args)
        state.status, state.reason = 403, "ACCESS_DENIED"
        return result

    monkeypatch.setattr(UsageReportService, "read", revoke)
    assert (await client.get(ROOT, params=DATES)).status_code == 403


@pytest.mark.asyncio
async def test_utc_day_grouping_and_no_content_or_user_metadata(reporting):
    client, _, seed, _, _ = reporting
    await seed(
        "offset",
        at="2026-12-02T00:30:00+07:00",
        question="PRIVATE_QUESTION",
        answer="PRIVATE_ANSWER",
    )
    response = await client.get(ROOT, params=DATES)
    assert response.status_code == 200
    data = response.json()["data"]
    assert data["items"][0]["day"] == "2026-12-01"
    assert "PRIVATE_" not in response.text and ACTOR not in response.text
    assert (await client.get(ROOT, params={**DATES, "page": 2})).json()["data"][
        "items"
    ] == []


@pytest.mark.asyncio
async def test_numeric_overflow_is_failure_not_partial_success(reporting):
    client, _, seed, _, _ = reporting
    for identifier in ("one", "two"):
        await seed(identifier, totalTokens=9007199254740991)
    result = await client.get(ROOT, params=DATES)
    assert result.status_code == 503 and result.json()["data"] is None


@pytest.mark.asyncio
async def test_timeout_and_storage_failure_are_sanitized(reporting, monkeypatch):
    from pymongo.errors import OperationFailure

    client, _, _, _, _ = reporting

    async def fail(self, *args):
        raise OperationFailure("PRIVATE_DATABASE_ERROR")

    monkeypatch.setattr(UsageReportService, "read", fail)
    response = await client.get(ROOT, params=DATES)
    assert response.status_code == 503 and "PRIVATE_DATABASE_ERROR" not in response.text

    async def timeout(self, *args):
        raise TimeoutError()

    monkeypatch.setattr(UsageReportService, "read", timeout)
    assert (await client.get(ROOT, params=DATES)).status_code == 504


@pytest.mark.asyncio
async def test_literal_model_filter_excludes_malformed_array_values(reporting):
    client, _, seed, _, _ = reporting
    await seed("scalar", model="model-a")
    await seed("legacy-array", model=["model-a", "model-b"])
    response = await client.get(
        ROOT, params={**DATES, "model": "model-a", "groupBy": "model"}
    )
    assert response.status_code == 200
    data = response.json()["data"]
    assert data["totals"]["requestCount"] == 1
    assert data["totals"]["modelUnavailableRequests"] == 0
    unfiltered = (await client.get(ROOT, params={**DATES, "groupBy": "model"})).json()[
        "data"
    ]
    assert unfiltered["totals"]["requestCount"] == 2
    assert unfiltered["totals"]["modelUnavailableRequests"] == 1


@pytest.mark.parametrize("role", [{}, ["tenant_admin"]])
@pytest.mark.asyncio
async def test_malformed_role_is_safe_dependency_error(reporting, role):
    client, state, _, _, _ = reporting
    state.wire_overrides = {"role": role}
    response = await client.get(ROOT, params=DATES)
    assert response.status_code == 502
    assert response.json()["error"]["errorCode"] == "DEPENDENCY_RESPONSE_INVALID"


@pytest.mark.parametrize("field", ["tenant", "course", "createdAt"])
@pytest.mark.asyncio
async def test_malformed_array_scope_is_excluded_from_aggregates(reporting, field):
    client, _, seed, _, _ = reporting
    await seed("valid-scope")
    selector = (
        {"tenant": [TENANT, OTHER]}
        if field == "tenant"
        else {"course": [COURSE, HIDDEN]}
        if field == "course"
        else {"createdAt": [datetime(2026, 12, 1, tzinfo=UTC)]}
    )
    await seed("malformed-scope", **selector)
    response = await client.get(ROOT, params={**DATES, "groupBy": "model"})
    assert response.status_code == 200
    assert response.json()["data"]["totals"]["requestCount"] == 1


@pytest.mark.asyncio
async def test_tenant_admission_quota_uses_vietnam_window_without_enabling_local_counter(
    reporting,
):
    client, state, _, _, app = reporting
    # Synthetic 18:00 UTC boundary: Vietnam is already in the next day.
    at = datetime.now(UTC).replace(hour=18, minute=0, second=0, microsecond=0)
    zone = timezone(timedelta(hours=7))
    day = at.astimezone(zone).date()
    reset = datetime.combine(day + timedelta(days=1), datetime.min.time(), tzinfo=zone)
    state.wire_overrides["quota"] = {
        "day": day.isoformat(),
        "limit": 100,
        "consumed": 8,
        "remaining": 92,
        "source": "tenant.chat_quota_daily",
        "timezone": "Asia/Ho_Chi_Minh",
        "resetAt": reset.astimezone(UTC).isoformat(),
        "asOf": at.isoformat(),
    }
    app.state.settings.CHAT_TENANT_DAILY_REQUEST_LIMIT = 0
    result = await client.get(ROOT, params=DATES)
    assert result.status_code == 200, result.text
    quota = result.json()["data"]["quota"]
    assert quota["tenantReservations"]["day"] == day.isoformat()
    assert quota["tenantReservations"]["remaining"] == 92
    assert quota["tenantReservations"]["timezone"] == "Asia/Ho_Chi_Minh"
    assert quota["chatRuntime"]["enabled"] is False
    state.wire_overrides["quota"]["resetAt"] = at.isoformat()
    rejected = await client.get(ROOT, params=DATES)
    assert rejected.status_code == 502
    state.wire_overrides["quota"].update(
        day="0001-01-01",
        asOf="0001-01-01T00:00:00+07:00",
        resetAt="0001-01-01T17:00:00Z",
    )
    ancient = await client.get(ROOT, params=DATES)
    assert ancient.status_code == 502
