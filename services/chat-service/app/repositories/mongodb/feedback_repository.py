"""Tenant-scoped, idempotent MongoDB feedback writes."""

import asyncio
import hashlib
import json
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from pymongo.errors import DuplicateKeyError, PyMongoError

from app.core.exceptions import ValidationException
from app.core.pagination import bson_datetime
from app.domain.entities.feedback import Feedback, needs_review

# A concurrent conversation delete conflicts until it commits, so wait between
# attempts: 50, 100, 200 and 400 ms.
_MAX_ATTEMPTS = 5
_RETRY_BASE_SECONDS = 0.05


class MongoFeedbackRepository:
    def __init__(self, uow: Any):
        self.uow = uow
        self.collection = uow.database["feedback"]

    def _entity(self, d: dict) -> Feedback:
        return Feedback(
            id=d["_id"],
            message_id=d["messageId"],
            user_id=d["userId"],
            rating=d["rating"],
            comment=d.get("comment"),
            reason=d.get("reason"),
            tenant_id=d["tenantId"],
            created_at=d["createdAt"],
            updated_at=d.get("updatedAt"),
        )

    async def get_by_message_id(
        self, message_id: str, tenant_id: str, owner_user_id: str
    ) -> Feedback | None:
        d = await self.collection.find_one(
            {
                "messageId": message_id,
                "tenantId": tenant_id,
                "ownerUserId": owner_user_id,
            },
            **self.uow.session_option(),
        )
        return self._entity(d) if d else None

    async def get_by_message_and_user(
        self, message_id: str, user_id: str, tenant_id: str
    ) -> Feedback | None:
        d = await self.collection.find_one(
            {
                "messageId": message_id,
                "userId": user_id,
                "tenantId": tenant_id,
                "ownerUserId": user_id,
            },
            **self.uow.session_option(),
        )
        return self._entity(d) if d else None

    async def save(self, feedback: Feedback) -> None:
        tenant_id = feedback.tenant_id
        owner_user_id = feedback.user_id
        if not tenant_id or not owner_user_id or not feedback.message_id:
            raise ValueError("Feedback requires tenant, owner, and message scope")
        now = bson_datetime(datetime.now(UTC))
        created = bson_datetime(feedback.created_at or now)
        natural = {
            "tenantId": tenant_id,
            "messageId": feedback.message_id,
            "userId": feedback.user_id,
            "ownerUserId": owner_user_id,
        }
        values: dict = {
            "rating": str(feedback.rating),
            "needsReview": needs_review(feedback.rating, feedback.reason),
            "updatedAt": now,
        }
        if feedback.comment is not None:
            values["comment"] = feedback.comment
        if feedback.reason is not None:
            values["reason"] = feedback.reason
        candidate_id = feedback.id or f"fb-{uuid4().hex[:12]}"
        for attempt in range(_MAX_ATTEMPTS):
            session = await self.uow.ensure_transaction()
            try:
                parent = await self.uow.database["messages"].find_one(
                    {
                        "_id": feedback.message_id,
                        "tenantId": tenant_id,
                        "ownerUserId": owner_user_id,
                        "role": "assistant",
                    },
                    session=session,
                )
                if not parent:
                    raise LookupError(
                        "Assistant message not found in tenant/owner scope"
                    )
                conversation_id = parent["conversationId"]
                if feedback.share_for_review is not None:
                    values["reviewVisible"] = False
                    values["reviewSnapshot"] = None
                    if feedback.share_for_review:
                        conversation = await self.uow.database[
                            "conversations"
                        ].find_one(
                            {
                                "_id": conversation_id,
                                "tenantId": tenant_id,
                                "ownerUserId": owner_user_id,
                                "status": "active",
                                "sourceScope": "course_only",
                            },
                            session=session,
                        )
                        if not conversation or not conversation.get("courseId"):
                            raise ValidationException(
                                "Only course-only feedback can be shared for review"
                            )
                        reply_to = parent.get("replyToMessageId")
                        if not isinstance(reply_to, str) or not reply_to:
                            raise ValidationException("Related question is unavailable")
                        question = await self.uow.database["messages"].find_one(
                            {
                                "_id": reply_to,
                                "conversationId": conversation_id,
                                "tenantId": tenant_id,
                                "ownerUserId": owner_user_id,
                                "role": "user",
                            },
                            session=session,
                        )
                        citations = (
                            await self.uow.database["citation_snapshots"]
                            .find(
                                {
                                    "tenantId": tenant_id,
                                    "ownerUserId": owner_user_id,
                                    "messageId": feedback.message_id,
                                },
                                session=session,
                            )
                            .sort("ordinal", 1)
                            .limit(21)
                            .to_list(length=21)
                        )
                        if len(citations) > 20:
                            raise ValidationException(
                                "Too many citations for a bounded review snapshot"
                            )
                        if any(
                            item.get("sourceType") != "official" for item in citations
                        ):
                            raise ValidationException(
                                "Personal source content cannot be shared for review"
                            )
                        if (
                            not question
                            or not isinstance(question.get("content"), str)
                            or not isinstance(parent.get("content"), str)
                        ):
                            raise ValidationException("Related question is unavailable")
                        values["reviewVisible"] = True
                        values["reviewCourseId"] = conversation["courseId"]
                        values["reviewSnapshot"] = {
                            "version": 2,
                            "questionMessageId": reply_to,
                            "question": str(question.get("content", ""))[:8000],
                            "answer": str(parent.get("content", ""))[:16000],
                            "student": "Học viên "
                            + hashlib.sha256(
                                json.dumps(
                                    [tenant_id, owner_user_id], separators=(",", ":")
                                ).encode("utf-8")
                            ).hexdigest(),
                            "sources": [
                                {
                                    key: item.get(key)
                                    for key in (
                                        "documentId",
                                        "documentName",
                                        "pageFrom",
                                        "pageTo",
                                        "citationId",
                                    )
                                }
                                for item in citations
                            ],
                            "sharedAt": now,
                        }
                if not await self.uow.conversations.fence_feedback_write(
                    conversation_id, tenant_id, owner_user_id
                ):
                    raise LookupError(
                        "Active parent conversation not found in tenant/owner scope"
                    )
                insert: dict = {
                    "_id": candidate_id,
                    **natural,
                    "conversationId": conversation_id,
                    "createdAt": created,
                }
                if feedback.comment is None:
                    insert["comment"] = None
                if feedback.reason is None:
                    insert["reason"] = None
                result = await self.collection.update_one(
                    natural,
                    {"$set": values, "$setOnInsert": insert},
                    upsert=True,
                    session=session,
                )
                if result.upserted_id is not None:
                    feedback.id = str(result.upserted_id)
                    feedback.created_at = created
                else:
                    existing = await self.collection.find_one(natural, session=session)
                    feedback.id = existing["_id"]
                    feedback.created_at = existing["createdAt"]
                break
            except DuplicateKeyError:
                await self.uow.rollback()
                session = await self.uow.ensure_transaction()
                try:
                    parent = await self.uow.database["messages"].find_one(
                        {
                            "_id": feedback.message_id,
                            "tenantId": tenant_id,
                            "ownerUserId": owner_user_id,
                            "role": "assistant",
                        },
                        session=session,
                    )
                    if not parent:
                        raise LookupError(
                            "Assistant message not found in tenant/owner scope"
                        )
                    if not await self.uow.conversations.fence_feedback_write(
                        parent["conversationId"], tenant_id, owner_user_id
                    ):
                        raise LookupError(
                            "Active parent conversation not found in tenant/owner scope"
                        )
                    existing = await self.collection.find_one(
                        {
                            "tenantId": tenant_id,
                            "messageId": feedback.message_id,
                            "userId": feedback.user_id,
                            "ownerUserId": owner_user_id,
                        },
                        session=session,
                    )
                    if existing is None:
                        raise
                    await self.collection.update_one(
                        {**natural, "_id": existing["_id"]},
                        {"$set": values},
                        upsert=False,
                        session=session,
                    )
                    feedback.id = existing["_id"]
                    feedback.created_at = existing["createdAt"]
                    break
                except PyMongoError as exc:
                    retryable = bool(
                        getattr(exc, "has_error_label", lambda _: False)(
                            "TransientTransactionError"
                        )
                    )
                    await self.uow.rollback()
                    if not retryable or attempt == _MAX_ATTEMPTS - 1:
                        raise
                    await asyncio.sleep(_RETRY_BASE_SECONDS * 2**attempt)
                except Exception:
                    await self.uow.rollback()
                    raise
            except PyMongoError as exc:
                retryable = bool(
                    getattr(exc, "has_error_label", lambda _: False)(
                        "TransientTransactionError"
                    )
                )
                await self.uow.rollback()
                if not retryable or attempt == _MAX_ATTEMPTS - 1:
                    raise
                await asyncio.sleep(_RETRY_BASE_SECONDS * 2**attempt)
        else:
            raise RuntimeError("Feedback transaction retry limit exhausted")
        feedback.updated_at = now

    async def list_by_messages(
        self, message_ids: list[str], tenant_id: str, owner_user_id: str
    ) -> dict[str, Feedback]:
        """Owner-scoped feedback for one history page; never returns other users' feedback."""
        if not message_ids:
            return {}
        cursor = self.collection.find(
            {
                "messageId": {"$in": list(message_ids)},
                "tenantId": tenant_id,
                "ownerUserId": owner_user_id,
                "userId": owner_user_id,
            },
            {
                "messageId": 1,
                "userId": 1,
                "rating": 1,
                "reason": 1,
                "tenantId": 1,
                "createdAt": 1,
                "updatedAt": 1,
            },
            **self.uow.session_option(),
        )
        found: dict[str, Feedback] = {}
        async for d in cursor:
            # History must not fail on one malformed legacy row; skip it instead.
            if "rating" not in d or not isinstance(d.get("messageId"), str):
                continue
            found[d["messageId"]] = Feedback(
                id=d["_id"],
                message_id=d["messageId"],
                user_id=d.get("userId", owner_user_id),
                rating=d["rating"],
                reason=d.get("reason"),
                tenant_id=d.get("tenantId", tenant_id),
                created_at=d.get("createdAt"),
                updated_at=d.get("updatedAt"),
            )
        return found

    async def delete_by_conversation(
        self, conversation_id: str, tenant_id: str, owner_user_id: str
    ) -> int:
        session = await self.uow.ensure_transaction()
        result = await self.collection.delete_many(
            {
                "conversationId": conversation_id,
                "tenantId": tenant_id,
                "ownerUserId": owner_user_id,
            },
            session=session,
        )
        return result.deleted_count
