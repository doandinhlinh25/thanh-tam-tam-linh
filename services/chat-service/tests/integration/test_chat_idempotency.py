"""Durable idempotency behavior using the task-owned Mongo replica set."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest

from app.ai.pipeline import PipelineResult
from app.domain.value_objects.tenant_context import TenantContext
from app.services.chat_service import ChatService
from app.services.errors import (
    FinalAuthorityUnavailableError,
    IdempotencyConflictError,
    IdempotencyOutcomeUnresolvedError,
)


class EmptyEvidencePipeline:
    def __init__(self):
        self.calls = 0

    async def run(self, **_kwargs):
        self.calls += 1
        return PipelineResult(
            "insufficient_evidence",
            "Không tìm thấy đủ bằng chứng.",
            metadata={"llm_called": False},
        )


@pytest.mark.asyncio
async def test_same_key_deduplicates_and_mismatched_payload_conflicts(mongo_uow):
    pipeline = EmptyEvidencePipeline()
    key = str(uuid4())
    context = TenantContext("t1", "u1", "course-1", "correlation-1")
    service = ChatService(
        pipeline=pipeline,
        uow=mongo_uow,
        idempotency_key_ring={"v1": "test-idempotency-secret-" + "x" * 32},
    )

    first = await service.answer_question(
        context, "Question one", idempotency_key=key
    )
    assert first.status == "insufficient_evidence"

    rotated_service = ChatService(
        pipeline=pipeline,
        uow=mongo_uow,
        idempotency_key_ring={
            "v1": "test-idempotency-secret-" + "x" * 32,
            "v2": "rotated-idempotency-secret-" + "y" * 32,
        },
        idempotency_key_version="v2",
    )
    with pytest.raises(FinalAuthorityUnavailableError):
        await rotated_service.answer_question(
            context, "Question one", idempotency_key=key
        )
    with pytest.raises(IdempotencyConflictError):
        await service.answer_question(
            context, "Different question", idempotency_key=key
        )

    assert pipeline.calls == 1
    rows = await mongo_uow.database["chat_operations"].find(
        {"tenantId": "t1", "userId": "u1"}
    ).to_list(length=5)
    assert len(rows) == 1
    assert rows[0]["state"] == "COMPLETED"
    assert rows[0]["payloadFingerprint"]
    assert rows[0]["keyHash"]
    assert key not in repr(rows[0])
    assert "Question one" not in repr(rows[0])
    assert rows[0]["fingerprintKeyVersion"] == "v1"

    await mongo_uow.operations.tombstone_conversation(
        "t1", "u1", first.conversation_id
    )
    with pytest.raises(IdempotencyOutcomeUnresolvedError):
        await rotated_service.answer_question(
            context, "Question one", idempotency_key=key
        )


@pytest.mark.asyncio
async def test_reconciliation_report_is_read_only_and_never_exposes_content(mongo_uow):
    from scripts.reconcile_operations import unresolved_operations

    now = datetime.now(UTC)
    operation_id = str(uuid4())
    await mongo_uow.database["chat_operations"].insert_one(
        {
            "tenantId": "t1",
            "userId": "u1",
            "courseId": "course-1",
            "operationId": operation_id,
            "state": "OUTCOME_UNKNOWN",
            "stateVersion": 4,
            "inferenceAttemptId": str(uuid4()),
            "updatedAt": now - timedelta(minutes=5),
            "question": "private query",
            "answer": "private answer",
        }
    )
    before = await mongo_uow.database["chat_operations"].find_one(
        {"operationId": operation_id}
    )
    report = await unresolved_operations(mongo_uow.database, now=now)
    after = await mongo_uow.database["chat_operations"].find_one(
        {"operationId": operation_id}
    )
    entry = next(row for row in report if row["operationId"] == operation_id)
    assert entry["state"] == "OUTCOME_UNKNOWN"
    assert "question" not in entry and "answer" not in entry
    assert before == after
