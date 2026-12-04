"""chat-p04-closure T7: usage/quota against a real MongoDB rs0 primary."""

from unittest.mock import AsyncMock

import httpx
import pytest
from pymongo import ASCENDING

from app.ai.pipeline import PipelineResult
from app.api.controllers.chat_controller import get_chat_service
from app.core.exceptions import QuotaExceededException
from app.dependencies import get_course_chat_context, get_delegation_issue_context
from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.auth_actor_delegation.context import DelegationIssueContext
from app.main import app
from app.services.chat_service import ChatService

TENANT = "b" * 24
OTHER_TENANT = "e" * 24
USER = "a" * 24
COURSE = "c" * 24


def _pipeline() -> AsyncMock:
    pipeline = AsyncMock()
    pipeline.run.return_value = PipelineResult(
        result_state="answered",
        answer="ok",
        citations=[],
        metadata={
            "llm_called": True,
            "llm_model": "synthetic-model",
            "prompt_tokens": 10,
            "completion_tokens": 5,
            "total_tokens": 15,
        },
    )
    return pipeline


@pytest.mark.asyncio
async def test_usage_persisted_per_answer_and_quota_is_tenant_scoped(mongo_uow):
    pipeline = _pipeline()

    def service(limit: int) -> ChatService:
        return ChatService(
            pipeline=pipeline,
            uow=mongo_uow,
            usage_repo=mongo_uow.usage,
            tenant_daily_request_limit=limit,
        )

    # Same client request ID twice must still count twice (keyed by message).
    ctx = TenantContext(TENANT, USER, COURSE, "reused-request-id")
    first = await service(2).answer_question(ctx, "q1")
    second = await service(2).answer_question(ctx, "q2")

    docs = [
        d async for d in mongo_uow.database["model_usage"].find({"tenantId": TENANT})
    ]
    assert sorted(d["messageId"] for d in docs) == sorted(
        [first.message_id, second.message_id]
    )
    assert all(d["ownerUserId"] == USER and d["totalTokens"] == 15 for d in docs)
    assert all(d["requestId"] == "reused-request-id" for d in docs)

    with pytest.raises(QuotaExceededException):
        await service(2).answer_question(ctx, "q3")
    assert await mongo_uow.database["model_usage"].count_documents({}) == 2
    assert await mongo_uow.database["messages"].count_documents({}) == 4

    # Another tenant has its own window.
    other = TenantContext(OTHER_TENANT, USER, COURSE, "req-other")
    await service(2).answer_question(other, "q4")
    assert (
        await mongo_uow.database["model_usage"].count_documents(
            {"tenantId": OTHER_TENANT}
        )
        == 1
    )


@pytest.mark.asyncio
async def test_usage_rolls_back_with_answer_transaction(mongo_uow):
    pipeline = _pipeline()
    service = ChatService(
        pipeline=pipeline, uow=mongo_uow, usage_repo=mongo_uow.usage
    )
    original = mongo_uow.usage.record

    async def failing_record(**kwargs):
        await original(**kwargs)
        raise RuntimeError("injected failure after usage write")

    mongo_uow.usage.record = failing_record
    with pytest.raises(RuntimeError):
        await service.answer_question(
            TenantContext(TENANT, USER, COURSE, "req-rb"), "question"
        )
    assert await mongo_uow.database["model_usage"].count_documents({}) == 0
    assert await mongo_uow.database["messages"].count_documents({}) == 0


@pytest.mark.asyncio
async def test_usage_indexes_and_legacy_index_drop(mongo_uow):
    from scripts.mongodb_migrate import ensure_indexes

    collection = mongo_uow.database["model_usage"]
    await collection.drop_index("usage_message")
    await collection.create_index(
        [("tenantId", ASCENDING), ("requestId", ASCENDING)],
        name="usage_request",
        unique=True,
    )
    await ensure_indexes(mongo_uow.database)
    info = await collection.index_information()
    assert "usage_request" not in info
    assert info["usage_message"]["unique"] is True
    assert "usage_tenant_window" in info


@pytest.mark.asyncio
async def test_public_route_returns_429_with_retry_after(mongo_uow, monkeypatch):
    for i in range(2):
        await mongo_uow.usage.record(
            tenant_id=TENANT,
            owner_user_id=USER,
            course_id=COURSE,
            conversation_id="conv-x",
            message_id=f"msg-{i}",
            request_id=None,
            status="answered",
            metadata={},
        )
    pipeline = _pipeline()
    app.dependency_overrides[get_chat_service] = lambda: ChatService(
        pipeline=pipeline,
        uow=mongo_uow,
        usage_repo=mongo_uow.usage,
        tenant_daily_request_limit=2,
    )
    app.dependency_overrides[get_course_chat_context] = lambda course_id: (
        TenantContext(TENANT, USER, course_id, "req-429")
    )
    app.dependency_overrides[get_delegation_issue_context] = lambda course_id: (
        DelegationIssueContext(
            TENANT, course_id, USER, "req-429", "tokenAdmin=s", "csrf"
        )
    )
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            response = await client.post(
                f"/api/v1/courses/{COURSE}/chat", json={"question": "q"}
            )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 429
    body = response.json()
    assert body["successful"] is False
    assert body["error"]["errorCode"] == "CHAT_QUOTA_EXCEEDED"
    assert int(response.headers["retry-after"]) >= 0
    pipeline.run.assert_not_awaited()
