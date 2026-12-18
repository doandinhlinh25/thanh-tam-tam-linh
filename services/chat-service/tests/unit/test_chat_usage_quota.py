"""chat-p04-closure T7: chat usage recording and per-tenant daily quota."""

from datetime import UTC, datetime
from unittest.mock import AsyncMock

import pytest

from app.ai.pipeline import PipelineResult
from app.core.config import Settings
from app.core.exceptions import QuotaExceededException
from app.domain.value_objects.tenant_context import TenantContext
from app.repositories.mongodb.usage_repository import (
    seconds_until_reset,
    utc_day_start,
)
from app.services.chat_service import ChatService

TENANT = "b" * 24
USER = "a" * 24
COURSE = "c" * 24


class FakeUsageRepo:
    def __init__(self, used: int = 0) -> None:
        self.used = used
        self.records: list[dict] = []
        self.count_calls: list[tuple] = []

    async def count_since(self, tenant_id, since):
        self.count_calls.append((tenant_id, since))
        return self.used

    async def record(self, **kwargs):
        self.records.append(kwargs)
        return "usage-1"


def _context() -> TenantContext:
    return TenantContext(TENANT, USER, COURSE, "req-1")


def _pipeline(result_state: str = "answered") -> AsyncMock:
    pipeline = AsyncMock()
    pipeline.run.return_value = PipelineResult(
        result_state=result_state,
        answer="ok",
        citations=[],
        metadata={
            "llm_called": result_state == "answered",
            "llm_model": "synthetic-model",
            "prompt_tokens": 11,
            "completion_tokens": 7,
            "total_tokens": 18,
            "candidates_count": 2,
        },
    )
    return pipeline


def _service(pipeline, usage, limit=0) -> tuple[ChatService, AsyncMock]:
    uow = AsyncMock()
    uow.conversations.get_by_id.return_value = None
    service = ChatService(
        pipeline=pipeline,
        uow=uow,
        usage_repo=usage,
        tenant_daily_request_limit=limit,
    )
    return service, uow


@pytest.mark.asyncio
@pytest.mark.parametrize("state", ["answered", "insufficient_evidence"])
async def test_usage_recorded_once_inside_answer_transaction(state):
    usage = FakeUsageRepo()
    service, uow = _service(_pipeline(state), usage)

    result = await service.answer_question(_context(), "question")

    assert len(usage.records) == 1
    record = usage.records[0]
    assert record["tenant_id"] == TENANT
    assert record["owner_user_id"] == USER
    assert record["course_id"] == COURSE
    assert record["message_id"] == result.message_id
    assert record["conversation_id"] == result.conversation_id
    assert record["status"] == state
    assert record["metadata"]["total_tokens"] == 18
    uow.begin.assert_awaited()
    uow.commit.assert_awaited_once()
    # Quota disabled by default: no counting query.
    assert usage.count_calls == []


@pytest.mark.asyncio
async def test_usage_not_recorded_when_pipeline_fails():
    usage = FakeUsageRepo()
    pipeline = AsyncMock()
    pipeline.run.side_effect = RuntimeError("upstream failure")
    service, uow = _service(pipeline, usage)

    with pytest.raises(RuntimeError):
        await service.answer_question(_context(), "question")

    assert usage.records == []
    uow.commit.assert_not_awaited()


@pytest.mark.asyncio
async def test_quota_exceeded_rejects_before_retrieval_and_llm():
    usage = FakeUsageRepo(used=3)
    pipeline = _pipeline()
    service, uow = _service(pipeline, usage, limit=3)

    with pytest.raises(QuotaExceededException) as raised:
        await service.answer_question(_context(), "question")

    assert raised.value.status_code == 429
    assert raised.value.error_code == "CHAT_QUOTA_EXCEEDED"
    assert 0 <= raised.value.retry_after_seconds <= 86_400
    pipeline.run.assert_not_awaited()
    assert usage.records == []
    uow.commit.assert_not_awaited()
    tenant, since = usage.count_calls[0]
    assert tenant == TENANT
    assert since == utc_day_start()


@pytest.mark.asyncio
async def test_quota_under_limit_allows_and_records():
    usage = FakeUsageRepo(used=2)
    service, _ = _service(_pipeline(), usage, limit=3)

    await service.answer_question(_context(), "question")

    assert len(usage.records) == 1


@pytest.mark.parametrize("bad", [None, -1, True, "5", 1.5])
def test_non_integer_or_negative_limit_disables_enforcement(bad):
    service, _ = _service(_pipeline(), FakeUsageRepo(), limit=bad)
    assert service.tenant_daily_request_limit == 0


def test_settings_limit_defaults_off_and_rejects_negative():
    assert Settings().CHAT_TENANT_DAILY_REQUEST_LIMIT == 0
    assert (
        Settings(chat_tenant_daily_request_limit=5).CHAT_TENANT_DAILY_REQUEST_LIMIT == 5
    )
    with pytest.raises(ValueError):
        Settings(chat_tenant_daily_request_limit=-1)


def test_quota_window_is_utc_day():
    now = datetime(2026, 12, 4, 23, 30, 15, tzinfo=UTC)
    assert utc_day_start(now) == datetime(2026, 12, 4, tzinfo=UTC)
    assert seconds_until_reset(now) == 30 * 60 - 15
