"""Conversation service handling thread lifecycle and message history."""

from typing import Any

from pymongo.errors import PyMongoError

from app.core.exceptions import NotFoundException
from app.core.pagination import encode_cursor
from app.domain.repositories.conversation_repository import IConversationRepository
from app.domain.repositories.feedback_repository import IFeedbackRepository
from app.domain.repositories.message_repository import IMessageRepository
from app.integrations.database.unit_of_work import UnitOfWork


def _get_attr_or_key(obj: Any, *keys: str, default: Any = None) -> Any:
    for k in keys:
        if isinstance(obj, dict):
            if k in obj and obj[k] is not None:
                return obj[k]
        elif hasattr(obj, k):
            v = getattr(obj, k)
            if v is not None:
                return v
    return default


def _normalized_rating(value: Any) -> str | None:
    """Same rule as FeedbackRequest.validate_rating (and the Postgres backfill)."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return "positive" if value >= 3 else "negative"
    text = str(value).strip().lower()
    if text.lstrip("-").isdigit():
        return "positive" if int(text) >= 3 else "negative"
    return text if text in ("positive", "negative") else None


def _my_feedback(feedback: Any) -> dict[str, Any] | None:
    """Public view of the caller's own feedback: rating and reason only, no comment."""
    if feedback is None:
        return None
    rating = _normalized_rating(feedback.rating)
    if rating is None:
        return None
    reason = feedback.reason if isinstance(feedback.reason, str) else None
    return {"rating": rating, "reason": reason}


class ConversationService:
    def __init__(
        self,
        conversation_repo: IConversationRepository,
        message_repo: IMessageRepository,
        feedback_repo: IFeedbackRepository | None = None,
        uow: UnitOfWork | None = None,
    ):
        self.conversation_repo = conversation_repo
        self.message_repo = message_repo
        self.feedback_repo = feedback_repo or (uow.feedbacks if uow else None)
        self.uow = uow

    async def list_conversations(
        self,
        tenant_id: str,
        user_id: str,
        course_id: str | None = None,
        source_scope: str | None = None,
        limit: int = 20,
        cursor: str | None = None,
    ) -> dict[str, Any]:
        """List conversations owned by authenticated user in active tenant."""
        if limit < 1:
            limit = 20
        fetch_limit = limit + 1
        items = await self.conversation_repo.list_by_user(
            user_id=user_id,
            tenant_id=tenant_id,
            course_id=course_id,
            source_scope=source_scope,
            limit=fetch_limit,
            cursor=cursor,
        )

        next_cursor = None
        if len(items) > limit:
            last_item = items[limit - 1]
            if last_item.created_at:
                next_cursor = encode_cursor(last_item.created_at, last_item.id)
            items = items[:limit]

        result_items = [
            {
                "conversation_id": c.id,
                "course_id": c.course_id,
                "source_scope": getattr(c, "source_scope", "course_only"),
                "title": c.title,
                "created_at": c.created_at,
                "updated_at": c.updated_at,
                "last_message_at": getattr(c, "last_message_at", None),
            }
            for c in items
        ]

        return {
            "successful": True,
            "data": {
                "items": result_items,
                "next_cursor": next_cursor,
            },
            "error": None,
        }

    async def get_conversation(
        self,
        tenant_id: str,
        user_id: str,
        conversation_id: str,
        limit: int = 50,
        cursor: str | None = None,
    ) -> dict[str, Any]:
        """Retrieve conversation detail and message history with owner access verification."""
        conv = await self.conversation_repo.get_by_id(
            conversation_id=conversation_id,
            tenant_id=tenant_id,
            user_id=user_id,
        )
        if not conv:
            raise NotFoundException(f"Conversation {conversation_id} not found")

        if limit < 1:
            limit = 50
        fetch_limit = limit + 1
        messages = await self.message_repo.list_by_conversation(
            conversation_id=conversation_id,
            tenant_id=tenant_id,
            owner_user_id=user_id,
            limit=fetch_limit,
            cursor=cursor,
        )

        next_cursor = None
        if len(messages) > limit:
            last_msg = messages[limit - 1]
            if last_msg.created_at:
                next_cursor = encode_cursor(last_msg.created_at, last_msg.id)
            messages = messages[:limit]

        assistant_ids = [
            m.id
            for m in messages
            if (m.role.value if hasattr(m.role, "value") else str(m.role))
            == "assistant"
        ]
        own_feedback = (
            await self.feedback_repo.list_by_messages(assistant_ids, tenant_id, user_id)
            if self.feedback_repo is not None and assistant_ids
            else {}
        )

        formatted_messages = []
        for m in messages:
            citations = []
            if m.citations:
                for c in m.citations:
                    evidence_id = _get_attr_or_key(
                        c, "evidence_id", "chunk_id", "evidenceId", default=""
                    )
                    doc_id = _get_attr_or_key(
                        c, "document_id", "documentId", default=""
                    )
                    doc_name = _get_attr_or_key(
                        c, "document_name", "title", "documentName", default=""
                    )
                    page_from = _get_attr_or_key(
                        c, "page_from", "page_number", "pageFrom", default=1
                    )
                    page_to = _get_attr_or_key(
                        c, "page_to", "page_number", "pageTo", default=page_from
                    )
                    cit_id = _get_attr_or_key(
                        c, "citation_id", "citationId", default=f"cit-{evidence_id}"
                    )
                    src_type = _get_attr_or_key(
                        c, "source_type", "sourceType", default="official"
                    )
                    snippet = _get_attr_or_key(c, "snippet", default="")
                    citations.append(
                        {
                            "citation_id": cit_id,
                            "evidence_id": evidence_id,
                            "source_type": src_type,
                            "document_id": doc_id,
                            "document_name": doc_name,
                            "page_from": page_from,
                            "page_to": page_to,
                            "snippet": snippet,
                        }
                    )

            role_str = m.role.value if hasattr(m.role, "value") else str(m.role)
            formatted_messages.append(
                {
                    "message_id": m.id,
                    "role": role_str,
                    "content": m.content,
                    "status": getattr(m, "status", None),
                    "citations": citations,
                    "created_at": m.created_at,
                    "my_feedback": _my_feedback(own_feedback.get(m.id))
                    if role_str == "assistant"
                    else None,
                }
            )

        return {
            "successful": True,
            "data": {
                "conversation_id": conv.id,
                "course_id": conv.course_id,
                "source_scope": getattr(conv, "source_scope", "course_only"),
                "title": conv.title,
                "messages": formatted_messages,
                "next_cursor": next_cursor,
                "created_at": conv.created_at,
                "updated_at": conv.updated_at,
            },
            "error": None,
        }

    async def delete_conversation(
        self,
        tenant_id: str,
        user_id: str,
        conversation_id: str,
    ) -> dict[str, Any]:
        """Delete conversation and associated messages/feedback with owner verification."""
        for attempt in range(3):
            try:
                if self.uow:
                    await self.uow.begin()
                conv = await self.conversation_repo.get_by_id(
                    conversation_id=conversation_id,
                    tenant_id=tenant_id,
                    user_id=user_id,
                )
                if not conv:
                    raise NotFoundException(f"Conversation {conversation_id} not found")

                if self.feedback_repo:
                    await self.feedback_repo.delete_by_conversation(
                        conversation_id, tenant_id, user_id
                    )

                operations = getattr(self.uow, "operations", None)
                if operations is not None:
                    await operations.tombstone_conversation(
                        tenant_id, user_id, conversation_id
                    )

                await self.message_repo.delete_by_conversation(
                    conversation_id, tenant_id, user_id
                )
                await self.conversation_repo.delete(
                    conversation_id=conversation_id,
                    tenant_id=tenant_id,
                    user_id=user_id,
                    hard_delete=True,
                )

                if self.uow:
                    await self.uow.commit()
                break
            except PyMongoError as exc:
                if self.uow:
                    await self.uow.rollback()
                retryable = bool(
                    getattr(exc, "has_error_label", lambda _: False)(
                        "TransientTransactionError"
                    )
                )
                if not retryable or attempt == 2:
                    raise
            except Exception:
                if self.uow:
                    await self.uow.rollback()
                raise

        return {
            "successful": True,
            "data": {
                "conversation_id": conversation_id,
                "deleted": True,
            },
            "error": None,
        }
