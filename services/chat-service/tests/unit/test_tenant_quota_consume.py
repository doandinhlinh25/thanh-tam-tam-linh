"""Chat consumes Tenant's quota v1 (contracts/openapi/tenant-chat-quota.v1.yaml)."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import UUID, uuid4

import httpx
import pytest

from app.ai.pipeline import PipelineResult
from app.api.controllers import chat_controller
from app.core.config import Settings
from app.core.exceptions import QuotaExceededException
from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.tenant_authorization.client import TenantAuthorizationClient
from app.integrations.tenant_authorization.errors import ChatAuthorizationError
from app.services.chat_service import ChatService

TENANT = "b" * 24
USER = "a" * 24
COURSE = "c" * 24


def _client(handler) -> tuple[TenantAuthorizationClient, httpx.AsyncClient]:
    http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return TenantAuthorizationClient("https://tenant.invalid", "service", http), http


async def _consume(client: TenantAuthorizationClient):
    return await client.consume_chat_quota(
        tenant_id=TENANT,
        course_id=COURSE,
        request_id=str(uuid4()),
        session_cookie="tokenAdmin=verified-session",
    )


@pytest.mark.asyncio
async def test_accepted_v1_response_with_counters_is_success():
    async def handler(request):
        body = request.read().decode()
        request_id = body.split('"requestId":"')[1].split('"')[0]
        return httpx.Response(
            200,
            json={
                "code": "success",
                "consumed": True,
                "requestId": request_id,
                "date": "2026-12-19",
                "timezone": "Asia/Ho_Chi_Minh",
                "resetAt": "2026-12-19T17:00:00.000Z",
                "limit": 100,
                "used": 1,
                "remaining": 99,
                "userLimit": 20,
                "userUsed": 1,
                "userRemaining": 19,
            },
        )

    client, http = _client(handler)
    response = await _consume(client)
    assert response.consumed is True
    await http.aclose()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "reason,error_code",
    [
        ("QUOTA_TENANT_DAILY_CHAT_EXCEEDED", "CHAT_QUOTA_EXCEEDED"),
        ("QUOTA_USER_DAILY_CHAT_EXCEEDED", "CHAT_USER_QUOTA_EXCEEDED"),
    ],
)
async def test_429_reasons_map_to_quota_exceeded_with_retry_after(reason, error_code):
    async def handler(_request):
        return httpx.Response(
            429,
            headers={"Retry-After": "3600"},
            json={
                "code": "error",
                "message": "Tenant đã đạt quota chat hôm nay!",
                "reasonCode": reason,
                "limit": 20,
                "used": 20,
                "resetAt": "2026-12-19T17:00:00.000Z",
            },
        )

    client, http = _client(handler)
    with pytest.raises(QuotaExceededException) as caught:
        await _consume(client)
    assert caught.value.status_code == 429
    assert caught.value.error_code == error_code
    assert caught.value.retry_after_seconds == 3600
    assert "quota chat hôm nay" not in caught.value.message
    await http.aclose()


@pytest.mark.asyncio
async def test_429_without_retry_after_uses_reset_at():
    reset_at = datetime.now(UTC) + timedelta(seconds=120)

    async def handler(_request):
        return httpx.Response(
            429,
            json={
                "code": "error",
                "message": "x",
                "reasonCode": "QUOTA_TENANT_DAILY_CHAT_EXCEEDED",
                "limit": 0,
                "used": 0,
                "resetAt": reset_at.isoformat(),
            },
        )

    client, http = _client(handler)
    with pytest.raises(QuotaExceededException) as caught:
        await _consume(client)
    assert 1 <= caught.value.retry_after_seconds <= 120
    await http.aclose()


@pytest.mark.asyncio
async def test_429_with_unknown_reason_fails_closed():
    async def handler(_request):
        return httpx.Response(
            429, json={"code": "error", "message": "x", "reasonCode": "OTHER"}
        )

    client, http = _client(handler)
    with pytest.raises(ChatAuthorizationError) as caught:
        await _consume(client)
    assert caught.value.status_code == 502
    await http.aclose()


@pytest.mark.asyncio
async def test_409_idempotency_conflict_fails_closed_as_conflict():
    async def handler(_request):
        return httpx.Response(
            409,
            json={
                "code": "error",
                "message": "requestId đã được sử dụng cho yêu cầu khác!",
                "reasonCode": "IDEMPOTENCY_CONFLICT",
            },
        )

    client, http = _client(handler)
    with pytest.raises(ChatAuthorizationError) as caught:
        await _consume(client)
    assert caught.value.status_code == 409
    assert caught.value.error_code == "CHAT_QUOTA_REQUEST_CONFLICT"
    await http.aclose()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "reason",
    ["QUOTA_MIGRATION_REQUIRED", "QUOTA_HISTORY_INCOMPLETE", "QUOTA_POLICY_INVALID"],
)
async def test_503_quota_rollout_states_are_dependency_unavailable(reason):
    async def handler(_request):
        return httpx.Response(
            503, json={"code": "error", "message": "x", "reasonCode": reason}
        )

    client, http = _client(handler)
    with pytest.raises(ChatAuthorizationError) as caught:
        await _consume(client)
    assert caught.value.status_code == 503
    assert caught.value.error_code == "AUTH_DEPENDENCY_FAILURE"
    await http.aclose()


def _pipeline() -> AsyncMock:
    pipeline = AsyncMock()
    pipeline.run.return_value = PipelineResult(
        result_state="answered", answer="ok", citations=[], metadata={}
    )
    return pipeline


def _context() -> TenantContext:
    return TenantContext(TENANT, USER, COURSE, "req-1")


@pytest.mark.asyncio
async def test_service_consumes_tenant_quota_instead_of_local_counter():
    usage = AsyncMock()
    usage.count_since.return_value = 10**6
    consumer = AsyncMock()
    uow = AsyncMock()
    uow.conversations.get_by_id.return_value = None
    service = ChatService(
        pipeline=_pipeline(),
        uow=uow,
        usage_repo=usage,
        tenant_daily_request_limit=1,
        quota_consumer=consumer,
    )

    await service.answer_question(_context(), "question")

    consumer.assert_awaited_once()
    context, operation_id = consumer.await_args.args
    assert context.course_id == COURSE
    assert UUID(operation_id).version == 4
    usage.count_since.assert_not_awaited()


@pytest.mark.asyncio
async def test_tenant_quota_rejection_stops_before_retrieval_and_llm():
    pipeline = _pipeline()
    consumer = AsyncMock(
        side_effect=QuotaExceededException("Tenant chat quota exceeded.")
    )
    uow = AsyncMock()
    uow.conversations.get_by_id.return_value = None
    service = ChatService(pipeline=pipeline, uow=uow, quota_consumer=consumer)

    with pytest.raises(QuotaExceededException):
        await service.answer_question(_context(), "question")
    pipeline.run.assert_not_awaited()


def test_quota_source_defaults_to_local_and_rejects_unknown():
    assert Settings(_env_file=None).CHAT_QUOTA_SOURCE == "local"
    assert Settings(_env_file=None, CHAT_QUOTA_SOURCE="tenant").CHAT_QUOTA_SOURCE == (
        "tenant"
    )
    with pytest.raises(ValueError):
        Settings(_env_file=None, CHAT_QUOTA_SOURCE="both")


@pytest.mark.asyncio
async def test_controller_consumer_forwards_verified_course_and_cookie():
    client = AsyncMock()
    request = SimpleNamespace(
        app=SimpleNamespace(state=SimpleNamespace(tenant_authorization_client=client)),
        headers=httpx.Headers({"cookie": "other=1; tokenAdmin=verified-session"}),
    )
    consume = chat_controller._tenant_quota_consumer(request)
    operation_id = str(uuid4())

    await consume(_context(), operation_id)

    client.consume_chat_quota.assert_awaited_once_with(
        tenant_id=TENANT,
        course_id=COURSE,
        request_id=operation_id,
        session_cookie="tokenAdmin=verified-session",
    )


@pytest.mark.asyncio
async def test_controller_consumer_fails_closed_without_tenant_client():
    request = SimpleNamespace(
        app=SimpleNamespace(state=SimpleNamespace(tenant_authorization_client=None)),
        headers=httpx.Headers({"cookie": "tokenAdmin=verified-session"}),
    )
    consume = chat_controller._tenant_quota_consumer(request)

    with pytest.raises(ChatAuthorizationError) as caught:
        await consume(_context(), str(uuid4()))
    assert caught.value.status_code == 503
