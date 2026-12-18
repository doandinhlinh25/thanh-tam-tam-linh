"""Backfill legacy PostgreSQL chat data into tt_chat_db and verify it.

Safety model:
* Reads only JSONL exports produced by ``psql`` (see ``EXPORT_SQL``); this tool
  never connects to PostgreSQL and can never modify or delete source data.
* Default mode is a dry run: transform + validate + report, no Mongo writes.
* ``--apply`` inserts with ``$setOnInsert`` keyed by ``_id``: idempotent and
  never overwrites documents that already exist in MongoDB.
* ``--compare`` re-derives the expected documents and checks counts and
  per-document checksums against MongoDB; exits non-zero on any mismatch.

Usage (from services/chat-service)::

    python -m scripts.postgres_backfill --input <dir>                 # dry run
    python -m scripts.postgres_backfill --input <dir> --apply
    python -m scripts.postgres_backfill --input <dir> --compare

Mongo target comes from ``--mongo-uri``/``--database`` or MONGODB_URI/MONGODB_DATABASE.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from app.core.pagination import bson_datetime

# One row_to_json object per line, e.g.:
#   psql "$PG_URI" -At -c "<sql>" > conversations.jsonl
EXPORT_SQL = {
    "conversations": "SELECT row_to_json(t) FROM conversations t ORDER BY id",
    "messages": "SELECT row_to_json(t) FROM messages t ORDER BY id",
    "feedbacks": "SELECT row_to_json(t) FROM feedbacks t ORDER BY id",
}

# Fields covered by the compare checksum (legacy-derived, stable fields only).
CHECKSUM_FIELDS = {
    "conversations": (
        "_id",
        "tenantId",
        "ownerUserId",
        "courseId",
        "title",
        "createdAt",
    ),
    "messages": (
        "_id",
        "tenantId",
        "ownerUserId",
        "conversationId",
        "role",
        "content",
        "refused",
        "refusalReason",
        "createdAt",
    ),
    "feedback": (
        "_id",
        "tenantId",
        "ownerUserId",
        "conversationId",
        "messageId",
        "userId",
        "rating",
        "comment",
        "createdAt",
    ),
}


@dataclass
class Plan:
    conversations: list[dict] = field(default_factory=list)
    messages: list[dict] = field(default_factory=list)
    feedback: list[dict] = field(default_factory=list)
    skipped: list[dict] = field(default_factory=list)

    def collections(self) -> dict[str, list[dict]]:
        return {
            "conversations": self.conversations,
            "messages": self.messages,
            "feedback": self.feedback,
        }

    def summary(self) -> dict[str, Any]:
        reasons: dict[str, int] = {}
        for item in self.skipped:
            reasons[item["reason"]] = reasons.get(item["reason"], 0) + 1
        return {
            "conversations": len(self.conversations),
            "messages": len(self.messages),
            "feedback": len(self.feedback),
            "skipped": len(self.skipped),
            "skippedByReason": reasons,
        }


def _parse_dt(value: Any) -> datetime | None:
    if value in (None, ""):
        return None
    if isinstance(value, datetime):
        parsed = value
    else:
        text = str(value).replace("Z", "+00:00")
        if " " in text and "T" not in text:
            text = text.replace(" ", "T", 1)
        parsed = datetime.fromisoformat(text)
    if parsed.tzinfo is None:
        # Legacy columns are timestamptz; a naive value is treated as UTC.
        parsed = parsed.replace(tzinfo=UTC)
    return bson_datetime(parsed)


def _rating(value: Any) -> str:
    # Mirrors app.schemas.feedback.request.FeedbackRequest.validate_rating.
    if isinstance(value, bool):
        raise TypeError("boolean rating")
    if isinstance(value, int):
        return "positive" if value >= 3 else "negative"
    text = str(value).strip().lower()
    if text.lstrip("-").isdigit():
        return "positive" if int(text) >= 3 else "negative"
    if text in ("positive", "negative"):
        return text
    raise ValueError(f"unsupported rating {value!r}")


def read_jsonl(path: Path) -> list[dict]:
    if not path.exists():
        return []
    rows = []
    with path.open(encoding="utf-8") as handle:
        for number, line in enumerate(handle, 1):
            line = line.strip()
            if not line:
                continue
            try:
                row = json.loads(line)
            except json.JSONDecodeError as exc:
                raise ValueError(f"{path.name}:{number}: invalid JSON") from exc
            if not isinstance(row, dict):
                raise TypeError(f"{path.name}:{number}: expected an object")
            rows.append(row)
    return rows


def build_plan(
    conversations: list[dict], messages: list[dict], feedbacks: list[dict]
) -> Plan:
    plan = Plan()

    def skip(kind: str, row_id: Any, reason: str) -> None:
        plan.skipped.append({"kind": kind, "id": row_id, "reason": reason})

    conv_by_id: dict[str, dict] = {}
    for row in conversations:
        cid, tenant, owner = row.get("id"), row.get("tenant_id"), row.get("user_id")
        if not cid or not tenant or not owner:
            skip("conversation", cid, "missing_scope")
            continue
        if cid in conv_by_id:
            skip("conversation", cid, "duplicate_id")
            continue
        created = _parse_dt(row.get("created_at")) or bson_datetime(datetime.now(UTC))
        doc = {
            "_id": cid,
            "tenantId": tenant,
            "ownerUserId": owner,
            "courseId": row.get("course_id"),
            "sourceScope": "course_only",
            "title": row.get("title"),
            "status": "active",
            "createdAt": created,
            "updatedAt": _parse_dt(row.get("updated_at")) or created,
            "lastMessageAt": None,
            "legacySource": "postgres",
        }
        conv_by_id[cid] = doc
        plan.conversations.append(doc)

    msg_by_id: dict[str, dict] = {}
    for row in messages:
        mid, cid = row.get("id"), row.get("conversation_id")
        parent = conv_by_id.get(cid)
        role = str(row.get("role") or "").lower()
        if not mid or parent is None:
            skip("message", mid, "orphan_message")
            continue
        if role not in ("user", "assistant"):
            skip("message", mid, "unsupported_role")
            continue
        if mid in msg_by_id:
            skip("message", mid, "duplicate_id")
            continue
        created = _parse_dt(row.get("created_at")) or parent["createdAt"]
        refused = bool(row.get("refused") or False)
        doc = {
            "_id": mid,
            "tenantId": parent["tenantId"],
            "ownerUserId": parent["ownerUserId"],
            "conversationId": cid,
            "role": role,
            "content": row.get("content") or "",
            "resultState": (
                ("insufficient_evidence" if refused else "answered")
                if role == "assistant"
                else None
            ),
            "requestId": None,
            "refused": refused,
            "refusalReason": row.get("refusal_reason"),
            "createdAt": created,
            "legacySource": "postgres",
        }
        msg_by_id[mid] = doc
        plan.messages.append(doc)
        if parent["lastMessageAt"] is None or created > parent["lastMessageAt"]:
            parent["lastMessageAt"] = created

    latest: dict[tuple, dict] = {}
    for row in feedbacks:
        fid, mid, user = row.get("id"), row.get("message_id"), row.get("user_id")
        message = msg_by_id.get(mid)
        if not fid or message is None:
            skip("feedback", fid, "orphan_feedback")
            continue
        if message["role"] != "assistant":
            skip("feedback", fid, "feedback_on_non_assistant")
            continue
        if user != message["ownerUserId"]:
            # Mongo feedback is owner-scoped; foreign-user feedback is not migrated.
            skip("feedback", fid, "feedback_user_not_owner")
            continue
        try:
            rating = _rating(row.get("rating"))
        except (TypeError, ValueError):
            skip("feedback", fid, "invalid_rating")
            continue
        created = _parse_dt(row.get("created_at")) or message["createdAt"]
        doc = {
            "_id": fid,
            "tenantId": message["tenantId"],
            "ownerUserId": message["ownerUserId"],
            "conversationId": message["conversationId"],
            "messageId": mid,
            "userId": user,
            "rating": rating,
            "comment": row.get("comment"),
            "reason": None,
            "createdAt": created,
            "updatedAt": created,
            "legacySource": "postgres",
        }
        key = (doc["tenantId"], mid, user)
        previous = latest.get(key)
        if previous is not None:
            older, newer = sorted(
                (previous, doc), key=lambda d: (d["createdAt"], d["_id"])
            )
            skip("feedback", older["_id"], "duplicate_natural_key")
            latest[key] = newer
        else:
            latest[key] = doc
    plan.feedback = sorted(latest.values(), key=lambda d: d["_id"])
    return plan


def checksum(collection: str, doc: dict) -> str:
    payload = {}
    for name in CHECKSUM_FIELDS[collection]:
        value = doc.get(name)
        if isinstance(value, datetime):
            value = bson_datetime(value).isoformat()
        payload[name] = value
    encoded = json.dumps(payload, sort_keys=True, ensure_ascii=False).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def load_plan(input_dir: Path) -> Plan:
    return build_plan(
        read_jsonl(input_dir / "conversations.jsonl"),
        read_jsonl(input_dir / "messages.jsonl"),
        read_jsonl(input_dir / "feedbacks.jsonl"),
    )


def apply_plan(db: Any, plan: Plan) -> dict[str, Any]:
    """Insert missing documents only; report pre-existing conflicting IDs."""
    result: dict[str, Any] = {"inserted": {}, "existing": {}, "conflicts": []}
    for name, docs in plan.collections().items():
        inserted = existing = 0
        collection = db[name]
        for doc in docs:
            outcome = collection.update_one(
                {"_id": doc["_id"]}, {"$setOnInsert": doc}, upsert=True
            )
            if outcome.upserted_id is not None:
                inserted += 1
                continue
            existing += 1
            current = collection.find_one({"_id": doc["_id"]}) or {}
            if (
                current.get("tenantId") != doc["tenantId"]
                or current.get("ownerUserId") != doc["ownerUserId"]
            ):
                result["conflicts"].append({"collection": name, "id": doc["_id"]})
        result["inserted"][name] = inserted
        result["existing"][name] = existing
    return result


def compare_plan(db: Any, plan: Plan) -> dict[str, Any]:
    report: dict[str, Any] = {"ok": True, "collections": {}}
    for name, docs in plan.collections().items():
        expected = {doc["_id"]: checksum(name, doc) for doc in docs}
        missing, mismatched = [], []
        if expected:
            found = {
                d["_id"]: checksum(name, d)
                for d in db[name].find({"_id": {"$in": list(expected)}})
            }
        else:
            found = {}
        for doc_id, digest in expected.items():
            if doc_id not in found:
                missing.append(doc_id)
            elif found[doc_id] != digest:
                mismatched.append(doc_id)
        report["collections"][name] = {
            "expected": len(expected),
            "found": len(found),
            "missing": missing,
            "mismatched": mismatched,
        }
        if missing or mismatched:
            report["ok"] = False
    return report


def _connect(uri: str, database: str):
    from bson.codec_options import CodecOptions
    from pymongo import MongoClient

    client = MongoClient(uri, serverSelectionTimeoutMS=5000, tz_aware=True)
    return client, client.get_database(
        database, codec_options=CodecOptions(tz_aware=True, tzinfo=UTC)
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--input", required=True, type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--apply", action="store_true")
    mode.add_argument("--compare", action="store_true")
    parser.add_argument("--mongo-uri", default=os.getenv("MONGODB_URI"))
    parser.add_argument(
        "--database", default=os.getenv("MONGODB_DATABASE", "tt_chat_db")
    )
    args = parser.parse_args(argv)

    plan = load_plan(args.input)
    output: dict[str, Any] = {"mode": "dry-run", "plan": plan.summary()}
    exit_code = 0
    if args.apply or args.compare:
        if not args.mongo_uri:
            parser.error("--mongo-uri or MONGODB_URI is required for --apply/--compare")
        client, db = _connect(args.mongo_uri, args.database)
        try:
            if args.apply:
                output["mode"] = "apply"
                output["apply"] = apply_plan(db, plan)
                if output["apply"]["conflicts"]:
                    exit_code = 2
            else:
                output["mode"] = "compare"
                output["compare"] = compare_plan(db, plan)
                if not output["compare"]["ok"]:
                    exit_code = 1
        finally:
            client.close()
    output["skipped"] = plan.skipped
    print(json.dumps(output, indent=2, default=str))
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
