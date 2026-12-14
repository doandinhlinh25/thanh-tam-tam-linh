"""Additive indexes for the evaluation API; never alter existing Chat indexes."""

import asyncio

from pymongo import ASCENDING, DESCENDING
from pymongo.errors import CollectionInvalid

from app.integrations.database.session import close_database, get_database


async def ensure_evaluation_indexes(db):
    for name in (
        "evaluation_sets",
        "evaluation_runs",
        "evaluation_guards",
        "evaluation_budgets",
    ):
        if name not in await db.list_collection_names():
            try:
                await db.create_collection(name)
            except CollectionInvalid:
                pass
    for collection, name in (
        ("evaluation_sets", "eval_set_scope"),
        ("evaluation_runs", "eval_run_scope"),
    ):
        await db[collection].create_index(
            [
                ("tenantId", ASCENDING),
                ("courseId", ASCENDING),
                ("createdAt", DESCENDING),
                ("_id", DESCENDING),
            ],
            name=name,
        )
    await db["evaluation_runs"].create_index(
        [
            ("tenantId", ASCENDING),
            ("setId", ASCENDING),
            ("createdAt", DESCENDING),
            ("_id", DESCENDING),
        ],
        name="eval_set_history",
    )


async def main():
    try:
        await ensure_evaluation_indexes(await get_database())
    finally:
        await close_database()


if __name__ == "__main__":
    asyncio.run(main())
