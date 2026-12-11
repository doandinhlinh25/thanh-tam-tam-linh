"""Current Tenant evaluation policy, with browser write proof kept request-local."""

import re

import httpx

from app.core.exceptions import (
    ForbiddenException,
    NotFoundException,
    UnauthorizedException,
    ValidationException,
)
from app.dependencies import _session_cookie
from app.services.feedback_review_service import ReportingUnavailable


async def evaluation_scope(
    request, tenant: str, course: str | None = None, *, write=False
):
    if not re.fullmatch(r"[a-f0-9]{24}", tenant) or (
        course and not re.fullmatch(r"[a-f0-9]{24}", course)
    ):
        raise ValidationException("Invalid tenant/course selector")
    if request.headers.getlist("x-tenant-id") != [tenant]:
        raise ValidationException("Selected tenant must match the path")
    settings = request.app.state.settings
    key = settings.CHAT_SERVICE_TOKEN.get_secret_value()
    if len(key) < 32 or not settings.TENANT_SERVICE_URL:
        raise ReportingUnavailable("Evaluation authorization is unavailable")
    headers = {"Authorization": "Bearer " + key, "Cookie": _session_cookie(request)}
    if write:
        origins, csrf = (
            request.headers.getlist("origin"),
            request.headers.getlist("x-csrf-token"),
        )
        if (
            len(origins) != 1
            or origins[0] == "null"
            or origins[0] not in settings.CORS_ORIGINS
        ):
            raise ForbiddenException("Invalid evaluation Origin")
        if (
            len(csrf) != 1
            or not csrf[0]
            or len(csrf[0]) > 256
            or any(c in csrf[0] for c in "\r\n")
        ):
            raise ForbiddenException("Invalid evaluation CSRF proof")
        headers.update(Origin=origins[0], **{"X-CSRF-Token": csrf[0]})
    action = "evaluation:write" if write else "evaluation:read"
    try:
        async with httpx.AsyncClient(timeout=3.0, follow_redirects=False) as client:
            response = await client.post(
                settings.TENANT_SERVICE_URL.rstrip("/")
                + "/internal/reporting/authorize",
                headers=headers,
                json={
                    "tenantId": tenant,
                    "action": action,
                    **({"courseId": course} if course else {}),
                },
            )
        payload = response.json()
    except (httpx.HTTPError, ValueError):
        raise ReportingUnavailable("Evaluation authorization is unavailable") from None
    if not isinstance(payload, dict):
        raise ReportingUnavailable("Invalid evaluation authorization response")
    reason = payload.get("reasonCode")
    if response.status_code == 401 and reason == "SESSION_INVALID":
        error = UnauthorizedException("Session is invalid")
        error.error_code = "SESSION_INVALID"
        raise error
    if response.status_code == 403 and reason in ("ACCESS_DENIED", "CSRF_INVALID"):
        raise ForbiddenException("Evaluation access denied")
    if response.status_code == 404 and reason == "RESOURCE_NOT_FOUND":
        raise NotFoundException("Evaluation course not found")
    data = payload.get("data")
    if (
        not response.is_success
        or payload.get("code") != "success"
        or not isinstance(data, dict)
        or data.get("tenantId") != tenant
        or data.get("action") != action
        or data.get("role") not in ("tenant_owner", "tenant_admin", "lecturer")
        or not isinstance(data.get("actorId"), str)
        or not re.fullmatch(r"[a-f0-9]{24}", data["actorId"])
        or not isinstance(data.get("scopeFingerprint"), str)
        or not re.fullmatch(r"[a-f0-9]{64}", data["scopeFingerprint"])
        or not isinstance(data.get("courses"), list)
        or len(data["courses"]) > 5000
    ):
        raise ReportingUnavailable("Invalid evaluation authorization scope")
    courses = data["courses"]
    if not all(
        isinstance(c, dict)
        and isinstance(c.get("id"), str)
        and re.fullmatch(r"[a-f0-9]{24}", c["id"])
        for c in courses
    ):
        raise ReportingUnavailable("Invalid evaluation course scope")
    if len({c["id"] for c in courses}) != len(courses) or (
        course and [c["id"] for c in courses] != [course]
    ):
        raise ReportingUnavailable("Invalid evaluation course scope")
    return data
