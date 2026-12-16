"""Read-only report of nonterminal Chat operations; never replays inference."""

import asyncio
import json
from datetime import UTC, datetime, timedelta

from app.integrations.database.session import close_database, get_database

STALE_AFTER = timedelta(minutes=2)
NONTERMINAL_STATES = [
    "CLAIMED",
    "INFERENCE_STARTED",
    "USAGE_RECORDED",
    "OUTCOME_UNKNOWN",
    "RELEASE_UNVERIFIED",
    "FAILED_SAFE_TO_RETRY",
]


async def unresolved_operations(database, *, now: datetime | None = None) -> list[dict]:
    """Return a content-free reconciliation report for stale operations."""
    current = now or datetime.now(UTC)
    cutoff = current - STALE_AFTER
    cursor = (
        database["chat_operations"]
        .find(
            {"state": {"$in": NONTERMINAL_STATES}, "updatedAt": {"$lte": cutoff}},
            {
                "_id": 0,
                "tenantId": 1,
                "userId": 1,
                "courseId": 1,
                "operationId": 1,
                "state": 1,
                "stateVersion": 1,
                "inferenceAttemptId": 1,
                "updatedAt": 1,
            },
        )
        .sort([("updatedAt", 1), ("operationId", 1)])
    )
    return await cursor.to_list(length=None)


async def main() -> None:
    try:
        database = await get_database()
        report = await unresolved_operations(database)
        print(json.dumps(report, default=str, separators=(",", ":")))
    finally:
        await close_database()


if __name__ == "__main__":
    asyncio.run(main())
