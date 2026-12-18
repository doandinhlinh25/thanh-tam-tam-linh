"""chat-p04-closure T3: backfill apply/compare against a real MongoDB rs0."""

import uuid
from datetime import UTC

import pytest
from bson.codec_options import CodecOptions
from pymongo import MongoClient

from scripts.postgres_backfill import apply_plan, build_plan, compare_plan

T = "tenant-1"
U = "user-1"


@pytest.fixture
def sync_db(mongo_test_uri):
    client = MongoClient(mongo_test_uri, serverSelectionTimeoutMS=3000, tz_aware=True)
    name = f"tt_chat_backfill_{uuid.uuid4().hex}"
    try:
        yield client.get_database(
            name, codec_options=CodecOptions(tz_aware=True, tzinfo=UTC)
        )
    finally:
        client.drop_database(name)
        client.close()


def _plan():
    return build_plan(
        [
            {
                "id": "c1",
                "tenant_id": T,
                "user_id": U,
                "course_id": "k",
                "title": "t",
                "created_at": "2026-11-01T10:00:00+00:00",
            }
        ],
        [
            {
                "id": "m1",
                "conversation_id": "c1",
                "role": "user",
                "content": "q",
                "created_at": "2026-11-01T10:00:01+00:00",
            },
            {
                "id": "m2",
                "conversation_id": "c1",
                "role": "assistant",
                "content": "a",
                "refused": False,
                "created_at": "2026-11-01T10:00:02+00:00",
            },
        ],
        [
            {
                "id": "f1",
                "message_id": "m2",
                "user_id": U,
                "rating": 4,
                "comment": None,
                "created_at": "2026-11-01T11:00:00+00:00",
            }
        ],
    )


def test_apply_is_idempotent_and_compare_detects_drift(sync_db):
    plan = _plan()

    first = apply_plan(sync_db, plan)
    assert first["inserted"] == {"conversations": 1, "messages": 2, "feedback": 1}
    assert first["conflicts"] == []
    assert compare_plan(sync_db, plan)["ok"] is True

    second = apply_plan(sync_db, plan)
    assert second["inserted"] == {"conversations": 0, "messages": 0, "feedback": 0}
    assert second["existing"] == {"conversations": 1, "messages": 2, "feedback": 1}
    assert sync_db["messages"].count_documents({}) == 2

    sync_db["messages"].update_one({"_id": "m2"}, {"$set": {"content": "tampered"}})
    sync_db["feedback"].delete_one({"_id": "f1"})
    report = compare_plan(sync_db, plan)
    assert report["ok"] is False
    assert report["collections"]["messages"]["mismatched"] == ["m2"]
    assert report["collections"]["feedback"]["missing"] == ["f1"]


def test_apply_never_overwrites_and_flags_foreign_scope(sync_db):
    sync_db["conversations"].insert_one(
        {"_id": "c1", "tenantId": "other-tenant", "ownerUserId": "x", "title": "keep"}
    )
    result = apply_plan(sync_db, _plan())
    assert {"collection": "conversations", "id": "c1"} in result["conflicts"]
    assert sync_db["conversations"].find_one({"_id": "c1"})["title"] == "keep"
