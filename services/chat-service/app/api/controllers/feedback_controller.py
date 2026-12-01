"""Feedback controller for user rating/corrections on assistant answers."""

from fastapi import APIRouter, Depends

from app.dependencies import get_mutating_verified_tenant_context, get_uow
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
    context: TenantContext = _AUTH_CONTEXT_DEPENDENCY,
    service: FeedbackService = _FEEDBACK_SERVICE_DEPENDENCY,
):
    """Create or update feedback for an assistant message."""
    return await service.submit_feedback(
        message_id=messageId,
        user_id=context.user_id,
        tenant_id=context.tenant_id,
        rating=payload.rating,
        comment=payload.comment,
        reason=payload.reason,
    )


@router.post("/feedback", response_model=FeedbackEnvelope)
async def submit_feedback_legacy(
    payload: FeedbackCreateRequest,
    context: TenantContext = _AUTH_CONTEXT_DEPENDENCY,
    service: FeedbackService = _FEEDBACK_SERVICE_DEPENDENCY,
):
    """Legacy feedback submission endpoint."""
    return await service.submit_feedback(
        message_id=payload.message_id or "",
        user_id=context.user_id,
        tenant_id=context.tenant_id,
        rating=payload.rating,
        comment=payload.comment,
    )
