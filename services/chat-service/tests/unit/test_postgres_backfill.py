"""chat-p04-closure T3: legacy PostgreSQL -> MongoDB backfill transform."""

import json
from datetime import UTC, datetime

import pytest

from scripts.postgres_backfill import build_plan, checksum, main, read_jsonl

T = "tenant-1"
U = "user-1"


def _rows():
    conversations = [
        {
            "id": "c1",
            "tenant_id": T,
            "user_id": U,
            "course_id": "course-1",
            "title": "Hello",
            "created_at": "2026-11-01T10:00:00.123456+00:00",
            "updated_at": None,
        },
        {
            "id": "c2",
            "tenant_id": None,
            "user_id": U,
            "course_id": None,
            "title": None,
            "created_at": "2026-11-01T10:00:00+00:00",
        },
    ]
    messages = [
        {
            "id": "m1",
            "conversation_id": "c1",
            "role": "user",
            "content": "q",
            "refused": False,
            "refusal_reason": None,
            "created_at": "2026-11-01 10:00:01+00",
        },
        {
            "id": "m2",
            "conversation_id": "c1",
            "role": "assistant",
            "content": "a",
            "refused": True,
            "refusal_reason": "insufficient_evidence",
            "created_at": "2026-11-01T10:00:02+00:00",
        },
        {
            "id": "m3",
            "conversation_id": "missing",
            "role": "user",
            "content": "x",
            "created_at": "2026-11-01T10:00:03+00:00",
        },
        {
            "id": "m4",
            "conversation_id": "c1",
            "role": "system",
            "content": "s",
            "created_at": "2026-11-01T10:00:04+00:00",
        },
    ]
    feedbacks = [
        {
            "id": "f1",
            "message_id": "m2",
            "user_id": U,
            "rating": 5,
            "comment": "good",
            "created_at": "2026-11-01T11:00:00+00:00",
        },
        {
            "id": "f2",
            "message_id": "m2",
            "user_id": U,
            "rating": 1,
            "comment": "later",
            "created_at": "2026-11-01T12:00:00+00:00",
        },
        {
            "id": "f3",
            "message_id": "m1",
            "user_id": U,
            "rating": 5,
            "created_at": "2026-11-01T11:00:00+00:00",
        },
        {
            "id": "f4",
            "message_id": "m2",
            "user_id": "intruder",
            "rating": 5,
            "created_at": "2026-11-01T11:00:00+00:00",
        },
        {"id": "f5", "message_id": "nope", "user_id": U, "rating": 5},
    ]
    return conversations, messages, feedbacks


def test_plan_maps_scope_and_reports_every_skip():
    plan = build_plan(*_rows())

    assert [c["_id"] for c in plan.conversations] == ["c1"]
    conv = plan.conversations[0]
    assert conv["ownerUserId"] == U and conv["status"] == "active"
    assert conv["createdAt"] == datetime(2026, 11, 1, 10, 0, 0, 123000, tzinfo=UTC)
    assert conv["updatedAt"] == conv["createdAt"]
    assert conv["lastMessageAt"] == datetime(2026, 11, 1, 10, 0, 2, tzinfo=UTC)

    assert [m["_id"] for m in plan.messages] == ["m1", "m2"]
    user_msg, assistant = plan.messages
    assert user_msg["resultState"] is None
    assert assistant["resultState"] == "insufficient_evidence"
    assert all(m["tenantId"] == T and m["ownerUserId"] == U for m in plan.messages)

    # Latest feedback wins per (tenant, message, user); rating mapped like the API.
    assert [f["_id"] for f in plan.feedback] == ["f2"]
    assert plan.feedback[0]["rating"] == "negative"
    assert plan.feedback[0]["conversationId"] == "c1"

    reasons = {(s["kind"], s["id"]): s["reason"] for s in plan.skipped}
    assert reasons == {
        ("conversation", "c2"): "missing_scope",
        ("message", "m3"): "orphan_message",
        ("message", "m4"): "unsupported_role",
        ("feedback", "f1"): "duplicate_natural_key",
        ("feedback", "f3"): "feedback_on_non_assistant",
        ("feedback", "f4"): "feedback_user_not_owner",
        ("feedback", "f5"): "orphan_feedback",
    }


def test_checksum_detects_content_change_and_ignores_unrelated_fields():
    plan = build_plan(*_rows())
    doc = dict(plan.messages[1])
    digest = checksum("messages", doc)
    assert checksum("messages", {**doc, "requestId": "new"}) == digest
    assert checksum("messages", {**doc, "content": "tampered"}) != digest


def test_dry_run_reads_jsonl_and_never_needs_mongo(tmp_path, capsys):
    conversations, messages, feedbacks = _rows()
    for name, rows in (
        ("conversations", conversations),
        ("messages", messages),
        ("feedbacks", feedbacks),
    ):
        (tmp_path / f"{name}.jsonl").write_text(
            "\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8"
        )

    assert main(["--input", str(tmp_path)]) == 0
    output = json.loads(capsys.readouterr().out)
    assert output["mode"] == "dry-run"
    assert output["plan"]["conversations"] == 1
    assert output["plan"]["messages"] == 2
    assert output["plan"]["feedback"] == 1
    assert output["plan"]["skipped"] == 7


def test_invalid_jsonl_fails_loudly(tmp_path):
    path = tmp_path / "conversations.jsonl"
    path.write_text("{not json}\n", encoding="utf-8")
    with pytest.raises(ValueError, match="conversations.jsonl:1"):
        read_jsonl(path)
