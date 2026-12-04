"""Conversation controller for managing user chat history."""

from fastapi import APIRouter, Depends, Query

from app.dependencies import (
    get_mutating_verified_tenant_context,
    get_uow,
    get_verified_tenant_context,
)
from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.database.unit_of_work import UnitOfWork
from app.schemas.conversation.response import (
    ConversationDeletionEnvelope,
    ConversationDetailEnvelope,
    ConversationListEnvelope,
)
from app.services.conversation_service import ConversationService

router = APIRouter()
_UOW_DEPENDENCY = Depends(get_uow)


def get_conversation_service(uow: UnitOfWork = _UOW_DEPENDENCY) -> ConversationService:
    return ConversationService(
        conversation_repo=uow.conversations,
        message_repo=uow.messages,
        feedback_repo=uow.feedbacks,
        uow=uow,
    )


_READ_CONTEXT_DEPENDENCY = Depends(get_verified_tenant_context)
_MUTATING_CONTEXT_DEPENDENCY = Depends(get_mutating_verified_tenant_context)
_CONVERSATION_SERVICE_DEPENDENCY = Depends(get_conversation_service)


@router.get("", response_model=ConversationListEnvelope)
async def list_conversations(
    course_id: str | None = Query(None),
    source_scope: str | None = Query(None),
    limit: int = Query(20, ge=1, le=100),
    cursor: str | None = Query(None),
    context: TenantContext = _READ_CONTEXT_DEPENDENCY,
    service: ConversationService = _CONVERSATION_SERVICE_DEPENDENCY,
):
    """List conversations owned by authenticated user."""
    return await service.list_conversations(
        tenant_id=context.tenant_id,
        user_id=context.user_id,
        course_id=course_id,
        source_scope=source_scope,
        limit=limit,
        cursor=cursor,
    )


@router.get("/{conversationId}", response_model=ConversationDetailEnvelope)
async def get_conversation(
    conversationId: str,
    limit: int = Query(50, ge=1, le=100),
    cursor: str | None = Query(None),
    context: TenantContext = _READ_CONTEXT_DEPENDENCY,
    service: ConversationService = _CONVERSATION_SERVICE_DEPENDENCY,
):
    """Get conversation details and messages verifying owner access."""
    return await service.get_conversation(
        tenant_id=context.tenant_id,
        user_id=context.user_id,
        conversation_id=conversationId,
        limit=limit,
        cursor=cursor,
    )


@router.delete("/{conversationId}", response_model=ConversationDeletionEnvelope)
async def delete_conversation(
    conversationId: str,
    context: TenantContext = _MUTATING_CONTEXT_DEPENDENCY,
    service: ConversationService = _CONVERSATION_SERVICE_DEPENDENCY,
):
    """Delete a conversation owned by the authenticated user."""
    return await service.delete_conversation(
        tenant_id=context.tenant_id,
        user_id=context.user_id,
        conversation_id=conversationId,
    )
