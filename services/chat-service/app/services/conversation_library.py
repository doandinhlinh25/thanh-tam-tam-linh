"""Conversation organization on the same owner-scoped documents used by Chat."""

import base64
import hashlib
import json
import re
from datetime import UTC, datetime

from fastapi.encoders import jsonable_encoder
from pymongo import ReturnDocument

from app.core.exceptions import (
    AppBaseException,
    ConflictException,
    NotFoundException,
    ValidationException,
)
from app.core.pagination import bson_datetime

MAX_EXPORT_MESSAGES = 2000
MAX_EXPORT_BYTES = 4 * 1024 * 1024


class LibraryUnavailable(AppBaseException):
    status_code = 503
    error_code = "DEPENDENCY_UNAVAILABLE"


class LibraryExportTooLarge(AppBaseException):
    status_code = 413
    error_code = "EXPORT_TOO_LARGE"


def revision(row):
    library = row.get("library", {})
    if not isinstance(library, dict):
        raise LibraryUnavailable("Conversation organization metadata is invalid")
    value = library.get("revision", 0)
    if (
        type(value) is not int
        or value < 0
        or any(
            type(library.get(key, False)) is not bool for key in ("pinned", "archived")
        )
    ):
        raise LibraryUnavailable("Conversation organization metadata is invalid")
    return value


def summary(row):
    current = revision(row)
    library = row.get("library", {})
    return {
        "conversationId": row["_id"],
        "courseId": row.get("courseId"),
        "sourceScope": row.get("sourceScope", "course_only"),
        "title": row.get("title"),
        "pinned": library.get("pinned", False),
        "archived": library.get("archived", False),
        "revision": current,
        "createdAt": row["createdAt"],
        "updatedAt": row["updatedAt"],
        "lastMessageAt": row.get("lastMessageAt"),
    }


class ConversationLibrary:
    def __init__(self, uow, tenant, owner):
        self.uow, self.db, self.tenant, self.owner = uow, uow.database, tenant, owner
        self.scope = {"tenantId": tenant, "ownerUserId": owner, "status": "active"}

    async def get(self, identifier):
        row = await self.db["conversations"].find_one(
            {**self.scope, "_id": identifier}, max_time_ms=2500
        )
        if not row:
            raise NotFoundException("Conversation not found")
        revision(row)
        return row

    async def search(self, q, course, archived, pinned, limit, cursor):
        match = dict(self.scope)
        if course is not None:
            match["courseId"] = course
        if q:
            match["title"] = {"$regex": re.escape(q), "$options": "i"}
        if archived != "all":
            match["library.archived"] = (
                True if archived == "archived" else {"$ne": True}
            )
        if pinned is not None:
            match["library.pinned"] = True if pinned else {"$ne": True}
        fingerprint = hashlib.sha256(
            json.dumps(
                [self.tenant, self.owner, q, course, archived, pinned],
                separators=(",", ":"),
            ).encode()
        ).hexdigest()
        pipeline = [
            {"$match": match},
            {"$set": {"__pin": {"$cond": [{"$eq": ["$library.pinned", True]}, 1, 0]}}},
        ]
        if cursor:
            try:
                if len(cursor) > 2048:
                    raise ValueError()
                decoded = json.loads(
                    base64.b64decode(
                        cursor + "=" * (-len(cursor) % 4), altchars=b"-_", validate=True
                    )
                )
                if not isinstance(decoded, list) or len(decoded) != 4:
                    raise ValueError()
                bound, pin, timestamp, identifier = decoded
                if (
                    bound != fingerprint
                    or type(pin) is not int
                    or pin not in (0, 1)
                    or not isinstance(identifier, str)
                    or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", identifier)
                ):
                    raise ValueError()
                at = datetime.fromisoformat(timestamp)
                if at.tzinfo is None:
                    raise ValueError()
                at = bson_datetime(at)
            except (ValueError, TypeError, UnicodeError, OverflowError):
                raise ValidationException(
                    "Invalid conversation library cursor"
                ) from None
            pipeline.append(
                {
                    "$match": {
                        "$or": [
                            {"__pin": {"$lt": pin}},
                            {"__pin": pin, "createdAt": {"$lt": at}},
                            {"__pin": pin, "createdAt": at, "_id": {"$lt": identifier}},
                        ]
                    }
                }
            )
        pipeline.extend(
            [
                {"$sort": {"__pin": -1, "createdAt": -1, "_id": -1}},
                {"$limit": limit + 1},
                {
                    "$project": {
                        key: 1
                        for key in (
                            "_id",
                            "courseId",
                            "sourceScope",
                            "title",
                            "library",
                            "createdAt",
                            "updatedAt",
                            "lastMessageAt",
                            "__pin",
                        )
                    }
                },
            ]
        )
        rows = await (
            await self.db["conversations"].aggregate(pipeline, maxTimeMS=2500)
        ).to_list(length=limit + 1)
        next_cursor = None
        if len(rows) > limit:
            last = rows[limit - 1]
            value = [
                fingerprint,
                last["__pin"],
                last["createdAt"].isoformat(),
                last["_id"],
            ]
            next_cursor = (
                base64.urlsafe_b64encode(
                    json.dumps(value, separators=(",", ":")).encode()
                )
                .decode()
                .rstrip("=")
            )
        return rows[:limit], next_cursor

    async def patch(self, identifier, payload):
        now = bson_datetime(datetime.now(UTC))
        changes = {"library.updatedAt": now, "updatedAt": now}
        for key in payload.model_fields_set - {"revision"}:
            changes["title" if key == "title" else "library." + key] = getattr(
                payload, key
            )
        if "title" in payload.model_fields_set:
            changes["library.customTitle"] = True
        expected = [{"library.revision": payload.revision}]
        if payload.revision == 0:
            expected.append({"library.revision": {"$exists": False}})
        row = await self.db["conversations"].find_one_and_update(
            {**self.scope, "_id": identifier, "$or": expected},
            {"$set": changes, "$inc": {"library.revision": 1}},
            return_document=ReturnDocument.AFTER,
            maxTimeMS=2500,
        )
        if not row:
            await self.get(identifier)
            raise ConflictException("Conversation organization revision changed")
        return row

    async def export(self, identifier, format):
        await self.uow.begin()
        try:
            row = await self.db["conversations"].find_one(
                {**self.scope, "_id": identifier},
                session=self.uow.session,
                max_time_ms=2500,
            )
            if not row:
                raise NotFoundException("Conversation not found")
            items, by_id, estimate = [], {}, 0
            cursor = (
                self.db["messages"]
                .find(
                    {
                        "tenantId": self.tenant,
                        "ownerUserId": self.owner,
                        "conversationId": identifier,
                    },
                    projection={
                        key: 1
                        for key in (
                            "_id",
                            "role",
                            "content",
                            "createdAt",
                            "resultState",
                        )
                    },
                    session=self.uow.session,
                )
                .sort([("createdAt", 1), ("_id", 1)])
                .limit(MAX_EXPORT_MESSAGES + 1)
                .max_time_ms(2500)
            )
            async for message in cursor:
                if (
                    len(items) >= MAX_EXPORT_MESSAGES
                    or not isinstance(message.get("content"), str)
                    or len(message["content"]) > 32000
                ):
                    raise LibraryExportTooLarge(
                        "Conversation exceeds bounded export limits"
                    )
                estimate += len(message["content"].encode("utf-8"))
                if estimate > MAX_EXPORT_BYTES:
                    raise LibraryExportTooLarge(
                        "Conversation exceeds bounded export limits"
                    )
                item = {
                    "messageId": message["_id"],
                    "role": message["role"],
                    "content": message["content"],
                    "createdAt": message["createdAt"],
                    "status": message.get("resultState"),
                    "citations": [],
                }
                items.append(item)
                by_id[message["_id"]] = item
            if by_id:
                citations = (
                    self.db["citation_snapshots"]
                    .find(
                        {
                            "tenantId": self.tenant,
                            "ownerUserId": self.owner,
                            "messageId": {"$in": list(by_id)},
                        },
                        projection={
                            key: 1
                            for key in (
                                "messageId",
                                "citationId",
                                "documentId",
                                "documentName",
                                "pageFrom",
                                "pageTo",
                            )
                        },
                        session=self.uow.session,
                    )
                    .sort([("messageId", 1), ("ordinal", 1)])
                    .max_time_ms(2500)
                )
                async for citation in citations:
                    destination = by_id[citation["messageId"]]["citations"]
                    if len(destination) >= 20:
                        raise LibraryExportTooLarge(
                            "Conversation citation export exceeds bounds"
                        )
                    # Historical source labels only; omit snippets, source text, URLs and storage keys.
                    name = citation.get("documentName", "")
                    if not isinstance(name, str) or len(name) > 512:
                        raise LibraryExportTooLarge(
                            "Conversation citation export exceeds bounds"
                        )
                    destination.append(
                        {
                            "citationId": citation.get("citationId"),
                            "documentId": citation.get("documentId"),
                            "documentName": name,
                            "pageFrom": citation.get("pageFrom"),
                            "pageTo": citation.get("pageTo"),
                        }
                    )
            data = {
                "conversation": summary(row),
                "messages": items,
                "messageCount": len(items),
                "citationMode": "historical_labels_without_snippets",
            }
            if format == "json":
                body = json.dumps(
                    jsonable_encoder(data), ensure_ascii=False, allow_nan=False
                ).encode("utf-8")
            else:
                text = [str(row.get("title") or "Conversation"), ""]
                for item in items:
                    text.extend(
                        [
                            f"[{item['createdAt'].isoformat()}] {item['role']}",
                            item["content"],
                        ]
                    )
                    for citation in item["citations"]:
                        text.append(
                            f"Source: {citation['documentName']} (pages {citation['pageFrom']}-{citation['pageTo']})"
                        )
                    text.append("")
                body = "\n".join(text).encode("utf-8")
            if len(body) > MAX_EXPORT_BYTES:
                raise LibraryExportTooLarge(
                    "Conversation exceeds bounded export limits"
                )
            await self.uow.commit()
            return body, row
        except BaseException:
            await self.uow.rollback()
            raise
