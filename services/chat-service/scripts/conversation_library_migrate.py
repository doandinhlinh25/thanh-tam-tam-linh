"""Additive owner/time index for conversation tools; never rewrite legacy rows."""

import asyncio

from app.integrations.database.session import close_database, get_database


async def ensure_library_indexes(db):
    await db["conversations"].create_index(
        [
            ("tenantId", 1),
            ("ownerUserId", 1),
            ("status", 1),
            ("library.archived", 1),
            ("createdAt", -1),
            ("_id", -1),
        ],
        name="conversation_library_owner",
    )


async def main():
    try:
        await ensure_library_indexes(await get_database())
    finally:
        await close_database()


if __name__ == "__main__":
    asyncio.run(main())
