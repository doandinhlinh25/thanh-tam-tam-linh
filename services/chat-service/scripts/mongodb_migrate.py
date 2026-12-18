"""Idempotently create Chat Service collections and MongoDB indexes."""

import asyncio

from pymongo import ASCENDING, DESCENDING
from pymongo.errors import CollectionInvalid

from app.integrations.database.session import close_database, get_database

INDEXES = {
    "chat_operations": [
        (
            [("tenantId", ASCENDING), ("operationId", ASCENDING)],
            "operation_identity",
            True,
        ),
        (
            [("tenantId", ASCENDING), ("userId", ASCENDING), ("keyHash", ASCENDING)],
            "operation_idempotency_scope",
            True,
            {"partialFilterExpression": {"keyHash": {"$type": "string"}}},
        ),
        (
            [("tenantId", ASCENDING), ("state", ASCENDING), ("updatedAt", ASCENDING)],
            "operation_recovery",
        ),
    ],
    "conversations": [
        (
            [
                ("tenantId", ASCENDING),
                ("ownerUserId", ASCENDING),
                ("status", ASCENDING),
                ("createdAt", DESCENDING),
                ("_id", DESCENDING),
            ],
            "conversation_owner_page",
        ),
        (
            [
                ("tenantId", ASCENDING),
                ("ownerUserId", ASCENDING),
                ("status", ASCENDING),
                ("courseId", ASCENDING),
                ("sourceScope", ASCENDING),
                ("createdAt", DESCENDING),
                ("_id", DESCENDING),
            ],
            "conversation_filtered_page",
        ),
    ],
    "messages": [
        (
            [
                ("tenantId", ASCENDING),
                ("ownerUserId", ASCENDING),
                ("conversationId", ASCENDING),
                ("createdAt", ASCENDING),
                ("_id", ASCENDING),
            ],
            "message_history_page",
        )
    ],
    "citation_snapshots": [
        ([("tenantId", ASCENDING), ("messageId", ASCENDING)], "citation_message"),
        (
            [
                ("tenantId", ASCENDING),
                ("messageId", ASCENDING),
                ("citationId", ASCENDING),
            ],
            "citation_natural_key",
            True,
        ),
        (
            [
                ("tenantId", ASCENDING),
                ("ownerUserId", ASCENDING),
                ("messageId", ASCENDING),
            ],
            "citation_owner_message",
        ),
    ],
    "feedback": [
        (
            [
                ("tenantId", ASCENDING),
                ("reviewVisible", ASCENDING),
                ("reviewCourseId", ASCENDING),
                ("createdAt", DESCENDING),
                ("_id", DESCENDING),
            ],
            "ops_review_page",
        ),
        (
            [("tenantId", ASCENDING), ("messageId", ASCENDING), ("userId", ASCENDING)],
            "feedback_message_user",
            True,
        ),
        (
            [
                ("tenantId", ASCENDING),
                ("ownerUserId", ASCENDING),
                ("conversationId", ASCENDING),
            ],
            "feedback_conversation_owner",
        ),
    ],
    "model_usage": [
        ([("tenantId", ASCENDING), ("messageId", ASCENDING)], "usage_message", True),
        ([("tenantId", ASCENDING), ("createdAt", ASCENDING)], "usage_tenant_window"),
    ],
    "inference_usage": [
        ([("tenantId", ASCENDING), ("requestId", ASCENDING)], "usage_request", True),
        (
            [
                ("tenantId", ASCENDING),
                ("operationId", ASCENDING),
                ("inferenceAttemptId", ASCENDING),
            ],
            "usage_attempt",
            True,
            {
                "partialFilterExpression": {
                    "operationId": {"$type": "string"},
                    "inferenceAttemptId": {"$type": "string"},
                }
            },
        ),
    ],
    "outbox_events": [([("eventId", ASCENDING)], "outbox_event", True)],
}

# Indexes from earlier bootstraps that conflict with current semantics.
# usage_request was unique on a client-influenced request ID and was never
# written by application code, so dropping it cannot lose data.
LEGACY_INDEXES = {"model_usage": ["usage_request"]}


async def ensure_indexes(db) -> None:
    for name, indexes in INDEXES.items():
        if name not in await db.list_collection_names():
            try:
                await db.create_collection(name)
            except CollectionInvalid:
                # A concurrent bootstrap may have created it.
                pass
        collection = db[name]
        existing = await collection.index_information()
        for legacy in LEGACY_INDEXES.get(name, []):
            if legacy in existing:
                await collection.drop_index(legacy)
        for spec in indexes:
            keys, index_name, *options = spec
            unique = bool(options and options[0])
            index_options = options[1] if len(options) > 1 else {}
            await collection.create_index(
                keys, name=index_name, unique=unique, **index_options
            )


async def migrate() -> None:
    db = await get_database()
    await ensure_indexes(db)


async def main() -> None:
    try:
        await migrate()
    finally:
        await close_database()


if __name__ == "__main__":
    asyncio.run(main())
