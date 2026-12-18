"""Read-only course feedback administration with explicit sharing consent."""

import hmac
import re
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute
from pydantic import BaseModel, ConfigDict, Field

from app.core.exceptions import (
    AppBaseException,
    ForbiddenException,
    NotFoundException,
    UnauthorizedException,
    ValidationException,
)
from app.dependencies import get_uow
from app.services.feedback_review_service import FeedbackReviewService, reporting_scope


class OperationsRoute(APIRoute):
    """Apply the new operations error/cache contract without changing existing Chat APIs."""

    def get_route_handler(self):
        handler = super().get_route_handler()

        async def handle(request):
            try:
                response = await handler(request)
            except AppBaseException as error:
                error.error_code = {
                    "FORBIDDEN": "ACCESS_DENIED",
                    "NOT_FOUND": "RESOURCE_NOT_FOUND",
                    "VALIDATION_ERROR": "VALIDATION_FAILED",
                }.get(error.error_code, error.error_code)
                response = await request.app.exception_handlers[AppBaseException](
                    request, error
                )
            except RequestValidationError:
                response = await request.app.exception_handlers[AppBaseException](
                    request,
                    operations_error(
                        ValidationException, "Request không hợp lệ", "VALIDATION_FAILED"
                    ),
                )
            response.headers["Cache-Control"] = "no-store"
            return response

        return handle


def operations_error(kind, message, code):
    error = kind(message)
    error.error_code = code
    return error


class FeedbackReviewSource(BaseModel):
    model_config = ConfigDict(extra="forbid")
    documentId: str | None = Field(max_length=128)
    documentName: str | None = Field(max_length=512)
    citationId: str | None = Field(max_length=128)
    pageFrom: int | None = Field(ge=1)
    pageTo: int | None = Field(ge=1)


class FeedbackReviewItem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str
    courseId: str
    course: str
    student: str = Field(max_length=128)
    question: str = Field(max_length=8000)
    answer: str = Field(max_length=16000)
    source: str
    sources: list[FeedbackReviewSource] = Field(max_length=20)
    rating: Literal["positive", "negative"]
    category: str
    reason: str | None = Field(max_length=255)
    comment: str | None = Field(max_length=2000)
    createdAt: datetime
    updatedAt: datetime | None
    sharedAt: datetime | None


class FeedbackReviewSummary(BaseModel):
    model_config = ConfigDict(extra="forbid")
    page: int
    pageSize: int
    total: int
    totalPages: int
    hasNextPage: bool
    hasPreviousPage: bool
    positive: int
    negative: int
    positiveRate: float | None
    needsReview: int = 0
    scopeFingerprint: str
    asOf: datetime


class FeedbackReviewPage(FeedbackReviewSummary):
    items: list[FeedbackReviewItem]


class FeedbackReviewEnvelope(BaseModel):
    successful: Literal[True] = True
    data: FeedbackReviewPage
    error: None = None


class FeedbackReviewSummaryEnvelope(BaseModel):
    successful: Literal[True] = True
    data: FeedbackReviewSummary
    error: None = None


class FeedbackReviewDetailEnvelope(BaseModel):
    successful: Literal[True] = True
    data: FeedbackReviewItem
    error: None = None


router = APIRouter(route_class=OperationsRoute)
uow_dependency = Depends(get_uow)


def enabled(request):
    if not request.app.state.settings.FEEDBACK_REVIEW_ENABLED:
        raise operations_error(
            ForbiddenException, "Feedback review is disabled", "FEATURE_DISABLED"
        )


@router.get(
    "/api/v1/tenants/{tenant_id}/feedback", response_model=FeedbackReviewEnvelope
)
@router.get(
    "/api/v1/tenants/{tenant_id}/feedback-summary",
    response_model=FeedbackReviewSummaryEnvelope,
)
async def list_feedback(
    tenant_id: str,
    request: Request,
    q: str = Query("", max_length=100),
    student: str = Query("", max_length=100),
    rating: Literal["positive", "negative"] | None = None,
    courseId: str | None = None,
    start: datetime | None = Query(None, alias="from"),  # noqa: B008 - FastAPI query parameters
    end: datetime | None = Query(None, alias="to"),  # noqa: B008 - FastAPI query parameters
    page: int = Query(1, ge=1, le=10000),
    pageSize: int = Query(20, ge=1, le=100),
    uow=uow_dependency,
):
    enabled(request)
    scope = await reporting_scope(request, tenant_id, courseId)
    summary_only = request.url.path.endswith("feedback-summary")
    data = await FeedbackReviewService(uow.database).read(
        scope,
        q=q,
        student=student,
        rating=rating,
        start=start,
        end=end,
        page=page,
        page_size=pageSize,
        include_items=not summary_only,
    )
    latest = await reporting_scope(request, tenant_id, courseId)
    if latest["scopeFingerprint"] != scope["scopeFingerprint"]:
        raise ForbiddenException("Reporting scope changed")
    if summary_only:
        data.pop("items", None)
    return {"successful": True, "data": data, "error": None}


@router.get(
    "/api/v1/tenants/{tenant_id}/feedback/{feedback_id}",
    response_model=FeedbackReviewDetailEnvelope,
)
async def feedback_detail(
    tenant_id: str, feedback_id: str, request: Request, uow=uow_dependency
):
    enabled(request)
    scope = await reporting_scope(request, tenant_id)
    data = await FeedbackReviewService(uow.database).read(
        scope, feedback_id=feedback_id
    )
    if not data["items"]:
        raise NotFoundException("Feedback not found")
    latest = await reporting_scope(request, tenant_id)
    if latest["scopeFingerprint"] != scope["scopeFingerprint"]:
        raise ForbiddenException("Reporting scope changed")
    return {"successful": True, "data": data["items"][0], "error": None}


class SummaryRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    tenantId: str = Field(pattern=r"^[a-f0-9]{24}$")
    courseId: str | None = Field(None, pattern=r"^[a-f0-9]{24}$")
    start: datetime | None = Field(None, alias="from")
    end: datetime | None = Field(None, alias="to")
    recentLimit: int = Field(5, ge=1, le=10)


@router.post("/internal/reporting/summary")
async def feedback_summary(
    payload: SummaryRequest, request: Request, uow=uow_dependency
):
    enabled(request)
    key = request.app.state.settings.CHAT_REPORTING_TOKEN.get_secret_value()
    if len(key) < 32 or not hmac.compare_digest(
        request.headers.get("authorization", ""), "Bearer " + key
    ):
        raise operations_error(
            UnauthorizedException,
            "Reporting service credential invalid",
            "SERVICE_CREDENTIAL_INVALID",
        )
    reference = request.headers.get("x-actor-delegation", "")
    if not re.fullmatch(r"ad1_[A-Za-z0-9_-]{43}", reference):
        raise ValidationException("Management actor required")
    scope = await reporting_scope(
        request, payload.tenantId, payload.courseId, reference
    )
    data = await FeedbackReviewService(uow.database).read(
        scope,
        start=payload.start,
        end=payload.end,
        page_size=payload.recentLimit,
        include_items=False,
    )
    latest = await reporting_scope(
        request, payload.tenantId, payload.courseId, reference
    )
    if latest["scopeFingerprint"] != scope["scopeFingerprint"]:
        raise ForbiddenException("Reporting scope changed")
    data.pop("items", None)
    return {"code": "success", "data": data}
