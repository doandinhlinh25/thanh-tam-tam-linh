"""Feedback controller for user rating/corrections on assistant answers."""

from fastapi import APIRouter, Depends, Request

from app.core.exceptions import NotFoundException, ValidationException
from app.dependencies import (
    _session_cookie,
    get_mutating_verified_tenant_context,
    get_uow,
)
from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.database.unit_of_work import UnitOfWork
from app.schemas.feedback.request import FeedbackCreateRequest, FeedbackRequest
from app.schemas.feedback.response import FeedbackEnvelope
from app.services.feedback_service import FeedbackService

router = APIRouter()
_UOW_DEPENDENCY = Depends(get_uow)


def get_feedback_service(uow: UnitOfWork = _UOW_DEPENDENCY) -> FeedbackService:
    return FeedbackService(
        feedback_repo=uow.feedbacks,
        message_repo=uow.messages,
        uow=uow,
    )


_AUTH_CONTEXT_DEPENDENCY = Depends(get_mutating_verified_tenant_context)
_FEEDBACK_SERVICE_DEPENDENCY = Depends(get_feedback_service)


@router.post("/messages/{messageId}/feedback", response_model=FeedbackEnvelope)
async def submit_message_feedback(
    messageId: str,
    payload: FeedbackRequest,
    request: Request,
    context: TenantContext = _AUTH_CONTEXT_DEPENDENCY,
    service: FeedbackService = _FEEDBACK_SERVICE_DEPENDENCY,
):
    """Create or update feedback for an assistant message."""
    if payload.share_for_review:
        await verify_sharing(request, service, context, messageId)
    return await service.submit_feedback(
        message_id=messageId,
        user_id=context.user_id,
        tenant_id=context.tenant_id,
        rating=payload.rating,
        comment=payload.comment,
        reason=payload.reason,
        **(
            {"share_for_review": payload.share_for_review}
            if payload.share_for_review is not None
            else {}
        ),
    )


@router.post("/feedback", response_model=FeedbackEnvelope)
async def submit_feedback_legacy(
    payload: FeedbackCreateRequest,
    request: Request,
    context: TenantContext = _AUTH_CONTEXT_DEPENDENCY,
    service: FeedbackService = _FEEDBACK_SERVICE_DEPENDENCY,
):
    """Legacy feedback submission endpoint."""
    if payload.share_for_review:
        await verify_sharing(request, service, context, payload.message_id or "")
    return await service.submit_feedback(
        message_id=payload.message_id or "",
        user_id=context.user_id,
        tenant_id=context.tenant_id,
        rating=payload.rating,
        comment=payload.comment,
        **(
            {"share_for_review": payload.share_for_review}
            if payload.share_for_review is not None
            else {}
        ),
    )


async def verify_sharing(request, service, context, message_id):
    """Sharing never bypasses current course feedback permission, even for an old conversation owner."""
    message = await service.message_repo.get_by_id(
        message_id, context.tenant_id, context.user_id
    )
    if not message or not service.uow:
        raise NotFoundException("Feedback message not found")
    conversation = await service.uow.conversations.get_by_id(
        message.conversation_id, context.tenant_id, context.user_id
    )
    if (
        not conversation
        or conversation.source_scope != "course_only"
        or not conversation.course_id
    ):
        raise ValidationException("Only current course feedback can be shared")
    client = request.app.state.tenant_authorization_client
    await client.check_course(
        tenant_id=context.tenant_id,
        course_id=conversation.course_id,
        action="feedback:write",
        session_cookie=_session_cookie(request),
    )
