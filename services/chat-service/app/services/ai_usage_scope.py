"""Current Tenant management scope; no user identity comes from browser input."""

import asyncio
import hashlib
import json
import re
from datetime import UTC, date, datetime, timedelta, timezone

import httpx
from pydantic import SecretStr

from app.core.exceptions import AppBaseException
from app.dependencies import _session_cookie

OBJECT_ID = re.compile(r"^[a-f0-9]{24}$")
MANAGERS = {"tenant_owner", "tenant_admin"}
MAX_COUNTER = 9007199254740991


class UsageReportError(AppBaseException):
    """Safe report/dependency failure without upstream body or credentials."""

    def __init__(self, status, code, message):
        super().__init__(message)
        self.status_code, self.error_code = status, code


def unavailable():
    return UsageReportError(
        502, "DEPENDENCY_RESPONSE_INVALID", "Invalid usage scope response"
    )


def counter(value):
    return type(value) is int and 0 <= value <= MAX_COUNTER


async def usage_scope(request, tenant_id, course_id):
    if not OBJECT_ID.fullmatch(tenant_id) or (
        course_id is not None and not OBJECT_ID.fullmatch(course_id)
    ):
        raise UsageReportError(400, "VALIDATION_FAILED", "Invalid tenant/course")
    if request.headers.getlist("x-tenant-id") != [tenant_id]:
        raise UsageReportError(
            400, "VALIDATION_FAILED", "Selected tenant must match path"
        )
    if request.headers.getlist("x-actor-delegation"):
        raise UsageReportError(
            400, "VALIDATION_FAILED", "Public reports require a browser session"
        )
    cookie = _session_cookie(request)
    settings = request.app.state.settings
    credential = getattr(settings, "CHAT_SERVICE_TOKEN", None)
    key = credential.get_secret_value() if isinstance(credential, SecretStr) else ""
    url = getattr(settings, "TENANT_SERVICE_URL", "")
    if len(key) < 32 or not url:
        raise UsageReportError(
            503, "DEPENDENCY_UNAVAILABLE", "Usage authorization unavailable"
        )
    try:
        async with (
            asyncio.timeout(4),
            httpx.AsyncClient(timeout=3, follow_redirects=False) as client,
            client.stream(
                "POST",
                url.rstrip("/") + "/internal/reporting/authorize",
                headers={"Authorization": "Bearer " + key, "Cookie": cookie},
                json={
                    "tenantId": tenant_id,
                    "action": "usage:read",
                    **({"courseId": course_id} if course_id else {}),
                },
            ) as response,
        ):
            parts, size = [], 0
            async for part in response.aiter_bytes():
                size += len(part)
                if size > 4 * 1024 * 1024:
                    raise unavailable()
                parts.append(part)
            payload = json.loads(b"".join(parts))
            status = response.status_code
    except (TimeoutError, httpx.TimeoutException):
        raise UsageReportError(
            504, "DEPENDENCY_TIMEOUT", "Usage authorization timed out"
        ) from None
    except httpx.HTTPError:
        raise UsageReportError(
            503, "DEPENDENCY_UNAVAILABLE", "Usage authorization unavailable"
        ) from None
    except (ValueError, UnicodeError):
        raise unavailable() from None
    if not isinstance(payload, dict):
        raise unavailable()
    expected = {401: "SESSION_INVALID", 403: "ACCESS_DENIED", 404: "RESOURCE_NOT_FOUND"}
    if (
        status in expected
        and payload.get("code") == "error"
        and payload.get("reasonCode") == expected[status]
    ):
        raise UsageReportError(status, expected[status], "Usage access denied")
    if status == 401 or status >= 500:
        raise UsageReportError(
            503, "DEPENDENCY_UNAVAILABLE", "Usage authorization unavailable"
        )
    data = payload.get("data")
    if status != 200 or payload.get("code") != "success" or not isinstance(data, dict):
        raise unavailable()
    if (
        data.get("tenantId") != tenant_id
        or data.get("action") != "usage:read"
        or not isinstance(data.get("role"), str)
        or data.get("role") not in MANAGERS | {"lecturer"}
        or not isinstance(data.get("actorId"), str)
        or not OBJECT_ID.fullmatch(data["actorId"])
    ):
        raise unavailable()
    courses = data.get("courses")
    if not isinstance(courses, list) or len(courses) > 5000:
        raise unavailable()
    for item in courses:
        if (
            not isinstance(item, dict)
            or not isinstance(item.get("id"), str)
            or not OBJECT_ID.fullmatch(item["id"])
            or not isinstance(item.get("name"), str)
            or len(item["name"]) > 512
            or not isinstance(item.get("code"), str)
            or len(item["code"]) > 128
        ):
            raise unavailable()
    identifiers = [item["id"] for item in courses]
    if identifiers != sorted(set(identifiers)) or (
        course_id and identifiers != [course_id]
    ):
        raise unavailable()
    fingerprint = hashlib.sha256(
        json.dumps(
            [data["actorId"], tenant_id, data["role"], identifiers],
            separators=(",", ":"),
        ).encode()
    ).hexdigest()
    if data.get("scopeFingerprint") != fingerprint or "quota" not in data:
        raise unavailable()
    quota = data["quota"]
    if data["role"] not in MANAGERS:
        if quota is not None:
            raise unavailable()
    else:
        legacy_keys = {"day", "limit", "consumed", "remaining", "source", "asOf"}
        if not isinstance(quota, dict):
            raise unavailable()
        tenant_policy = quota.get("source") == "tenant.chat_quota_daily"
        expected_keys = (
            legacy_keys | {"timezone", "resetAt"} if tenant_policy else legacy_keys
        )
        if set(quota) != expected_keys:
            raise unavailable()
        try:
            day = date.fromisoformat(quota["day"])
            at = datetime.fromisoformat(quota["asOf"])
            if at.tzinfo is None:
                raise ValueError("Quota asOf requires a timezone")
            at = at.astimezone(UTC)
            zone = timezone(timedelta(hours=7)) if tenant_policy else UTC
            valid_date = (
                day.isoformat() == quota["day"]
                and at.tzinfo is not None
                and at.astimezone(zone).date() == day
            )
            if tenant_policy:
                reset = datetime.fromisoformat(quota["resetAt"])
                expected_reset = datetime.combine(
                    day + timedelta(days=1), datetime.min.time(), tzinfo=zone
                )
                valid_date = (
                    valid_date
                    and quota["timezone"] == "Asia/Ho_Chi_Minh"
                    and reset.tzinfo is not None
                    and reset == expected_reset
                )
        except (ValueError, TypeError, AttributeError, OverflowError):
            raise unavailable() from None
        if (
            not valid_date
            or quota["source"] not in {"tenant.daily_usage", "tenant.chat_quota_daily"}
            or not all(
                counter(quota[key]) for key in ("limit", "consumed", "remaining")
            )
            or quota["remaining"] != max(0, quota["limit"] - quota["consumed"])
        ):
            raise unavailable()
    return data
