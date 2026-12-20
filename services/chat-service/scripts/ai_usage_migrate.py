"""Additive scope/time reporting index; existing usage/accounting is never rewritten."""

import asyncio

from app.integrations.database.session import close_database, get_database


async def ensure_usage_report_index(db):
    await db["model_usage"].create_index(
        [("tenantId", 1), ("courseId", 1), ("createdAt", 1)],
        name="usage_reporting_scope",
        collation={"locale": "simple"},
    )


async def main():
    try:
        await ensure_usage_report_index(await get_database())
    finally:
        await close_database()


if __name__ == "__main__":
    asyncio.run(main())
