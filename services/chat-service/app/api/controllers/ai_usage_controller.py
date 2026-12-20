"""Current authorized management usage aggregates; no conversation content."""

import asyncio
import re
from datetime import UTC, date, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request
from pymongo.errors import PyMongoError

from app.api.controllers.feedback_review_controller import OperationsRoute
from app.dependencies import get_uow
from app.services.ai_usage_report import UsageReportService, quota_view
from app.services.ai_usage_scope import UsageReportError, usage_scope

router = APIRouter(route_class=OperationsRoute, tags=["AI usage"])
UOW = Depends(get_uow)


def day(value, default):
    if value is None:
        return default
    try:
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            raise ValueError()
        return date.fromisoformat(value)
    except ValueError:
        raise UsageReportError(
            400, "VALIDATION_FAILED", "Dates must be UTC YYYY-MM-DD"
        ) from None


@router.get("/api/v1/tenants/{tenantId}/ai-usage")
async def report(
    request: Request,
    tenantId: str,
    start: str | None = Query(None, alias="from", max_length=10),
    end: str | None = Query(None, alias="to", max_length=10),
    courseId: str | None = Query(None, pattern=r"^[a-f0-9]{24}$"),
    model: str | None = Query(None, min_length=1, max_length=128),
    groupBy: Literal["day", "course", "model", "day-course-model"] = "day",
    page: int = Query(1, ge=1, le=10000),
    pageSize: int = Query(20, ge=1, le=100),
    uow=UOW,
):
    if not getattr(request.app.state.settings, "AI_USAGE_REPORTS_ENABLED", False):
        raise UsageReportError(403, "FEATURE_DISABLED", "AI usage reports are disabled")
    for key in request.query_params:
        if (
            key
            not in {"from", "to", "courseId", "model", "groupBy", "page", "pageSize"}
            or len(request.query_params.getlist(key)) != 1
        ):
            raise UsageReportError(
                400, "VALIDATION_FAILED", "Unknown or duplicate query"
            )
    if request.headers.get("transfer-encoding") or request.headers.get(
        "content-length"
    ) not in (None, "0"):
        raise UsageReportError(
            400, "VALIDATION_FAILED", "Read requests cannot contain a body"
        )
    today = datetime.now(UTC).date()
    first, last = (
        day(start, today - timedelta(days=6)),
        day(end, today + timedelta(days=1)),
    )
    if not 1 <= (last - first).days <= 93 or (
        model is not None
        and (model != model.strip() or any(ord(c) < 32 or ord(c) == 127 for c in model))
    ):
        raise UsageReportError(400, "VALIDATION_FAILED", "Invalid report range/model")
    try:
        async with asyncio.timeout(18):
            scope = await usage_scope(request, tenantId, courseId)
            data, used, current_day = await UsageReportService(uow).read(
                scope, first, last, model, groupBy, page, pageSize
            )
            current = await usage_scope(request, tenantId, courseId)
            if (
                current["actorId"] != scope["actorId"]
                or current["role"] != scope["role"]
                or current["scopeFingerprint"] != scope["scopeFingerprint"]
            ):
                raise UsageReportError(
                    409, "SCOPE_CHANGED", "Reporting scope changed; retry"
                )
            data["quota"] = quota_view(
                current,
                used,
                current_day,
                getattr(
                    request.app.state.settings, "CHAT_TENANT_DAILY_REQUEST_LIMIT", 0
                ),
            )
            data["quotaVisibility"] = "tenant_managers_only"
            data["coverage"] = "persisted_course_chat_responses"
            return {"successful": True, "data": data, "error": None}
    except TimeoutError:
        raise UsageReportError(
            504, "DEPENDENCY_TIMEOUT", "Usage reporting timed out"
        ) from None
    except PyMongoError:
        raise UsageReportError(
            503, "USAGE_STORAGE_UNAVAILABLE", "Usage storage unavailable"
        ) from None
