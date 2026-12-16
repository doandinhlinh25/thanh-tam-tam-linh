"""Tenant-scoped chat usage records.

``model_usage`` holds one record per persisted answer (daily request limit).
``inference_usage`` holds content-free per-attempt inference facts.
"""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

from app.core.pagination import bson_datetime
from app.domain.entities.inference_usage import InferenceUsage
from app.domain.repositories.usage_repository import IUsageRepository


def utc_day_start(now: datetime | None = None) -> datetime:
    """Return the start of the current UTC day (quota window)."""
    current = (now or datetime.now(UTC)).astimezone(UTC)
    return current.replace(hour=0, minute=0, second=0, microsecond=0)


def seconds_until_reset(now: datetime | None = None) -> int:
    """Seconds until the next UTC-day quota window starts."""
    current = (now or datetime.now(UTC)).astimezone(UTC)
    reset = utc_day_start(current) + timedelta(days=1)
    return max(0, int((reset - current).total_seconds()))


class MongoUsageRepository(IUsageRepository):
    """One usage document per persisted assistant answer.

    The natural key is ``(tenantId, messageId)`` so a client-supplied, reused
    ``X-Request-ID`` can neither collide nor bypass quota counting.
    """

    def __init__(self, uow: Any):
        self.uow = uow
        self.collection = uow.database["model_usage"]
        self.attempts = uow.database["inference_usage"]

    async def record(
        self,
        *,
        tenant_id: str,
        owner_user_id: str,
        course_id: str | None,
        conversation_id: str,
        message_id: str,
        request_id: str | None,
        status: str,
        metadata: dict[str, Any] | None,
        created_at: datetime | None = None,
    ) -> str:
        if not tenant_id or not owner_user_id or not message_id:
            raise ValueError("Usage requires tenant, owner, and message scope")
        meta = metadata or {}

        def _int(key: str) -> int:
            value = meta.get(key, 0)
            return value if isinstance(value, int) and value >= 0 else 0

        usage_id = f"usage-{uuid4().hex[:12]}"
        document = {
            "_id": usage_id,
            "tenantId": tenant_id,
            "ownerUserId": owner_user_id,
            "courseId": course_id,
            "conversationId": conversation_id,
            "messageId": message_id,
            "requestId": request_id,
            "status": status,
            "llmCalled": bool(meta.get("llm_called", False)),
            "model": meta.get("llm_model") or None,
            "promptTokens": _int("prompt_tokens"),
            "completionTokens": _int("completion_tokens"),
            "totalTokens": _int("total_tokens"),
            "candidatesCount": _int("candidates_count"),
            "latencyMs": _int("latency_ms"),
            "createdAt": bson_datetime(created_at or datetime.now(UTC)),
        }
        await self.collection.update_one(
            {"tenantId": tenant_id, "messageId": message_id},
            {"$setOnInsert": document},
            upsert=True,
            **self.uow.session_option(),
        )
        return usage_id

    async def count_since(self, tenant_id: str, since: datetime) -> int:
        """Count tenant usage records created at or after ``since``."""
        return await self.collection.count_documents(
            {"tenantId": tenant_id, "createdAt": {"$gte": bson_datetime(since)}},
            **self.uow.session_option(),
        )

    async def save(self, usage: InferenceUsage) -> None:
        """Idempotently upsert per-attempt inference facts."""
        document = usage.to_document()
        created_at = document.pop("createdAt")
        await self.attempts.update_one(
            {"_id": document["_id"]},
            {
                "$setOnInsert": {"createdAt": created_at},
                "$set": {key: value for key, value in document.items() if key != "_id"},
            },
            upsert=True,
        )
