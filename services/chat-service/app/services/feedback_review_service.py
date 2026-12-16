"""Dedicated consent-aware read view; never relax ordinary conversation ownership."""

import re
from datetime import UTC, datetime
from typing import Any

import httpx

from app.core.exceptions import (
    AppBaseException,
    ForbiddenException,
    ValidationException,
)
from app.dependencies import _session_cookie


class ReportingUnavailable(AppBaseException):
    status_code = 503
    error_code = "DEPENDENCY_UNAVAILABLE"


async def reporting_scope(
    request, tenant_id: str, course_id: str | None = None, reference: str | None = None
):
    if not re.fullmatch(r"[a-f0-9]{24}", tenant_id) or (
        course_id and not re.fullmatch(r"[a-f0-9]{24}", course_id)
    ):
        raise ValidationException("Invalid tenant/course selector")
    settings = request.app.state.settings
    key = settings.CHAT_SERVICE_TOKEN.get_secret_value()
    if len(key) < 32 or not settings.TENANT_SERVICE_URL:
        raise ReportingUnavailable("Reporting authorization is unavailable")
    headers = {"Authorization": "Bearer " + key}
    if reference:
        headers["x-actor-delegation"] = reference
    else:
        selectors = request.headers.getlist("x-tenant-id")
        if selectors != [tenant_id]:
            raise ValidationException("Selected tenant must match the path")
        headers["Cookie"] = _session_cookie(request)
    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            response = await client.post(
                settings.TENANT_SERVICE_URL.rstrip("/")
                + "/internal/reporting/authorize",
                headers=headers,
                json={
                    "tenantId": tenant_id,
                    "action": "feedback:read",
                    **({"courseId": course_id} if course_id else {}),
                },
            )
        payload = response.json()
    except (httpx.HTTPError, ValueError):
        raise ReportingUnavailable("Reporting authorization is unavailable") from None
    if not isinstance(payload, dict):
        raise ReportingUnavailable("Invalid reporting authorization response")
    expected_errors = {
        401: "SESSION_INVALID",
        403: "ACCESS_DENIED",
        404: "RESOURCE_NOT_FOUND",
    }
    if (
        payload.get("reasonCode") == expected_errors.get(response.status_code)
        and response.status_code in expected_errors
    ):
        error = ForbiddenException("Reporting access denied")
        error.status_code = response.status_code
        error.error_code = (
            "SESSION_INVALID"
            if response.status_code == 401
            else "RESOURCE_NOT_FOUND"
            if response.status_code == 404
            else "ACCESS_DENIED"
        )
        raise error
    data = payload.get("data", {})
    if (
        not response.is_success
        or payload.get("code") != "success"
        or not isinstance(data, dict)
        or data.get("tenantId") != tenant_id
        or not isinstance(data.get("courses"), list)
    ):
        raise ReportingUnavailable("Invalid reporting authorization response")
    if (
        data.get("action") != "feedback:read"
        or data.get("role") not in ("tenant_owner", "tenant_admin", "lecturer")
        or not isinstance(data.get("actorId"), str)
        or not re.fullmatch(r"[a-f0-9]{24}", data["actorId"])
        or not isinstance(data.get("scopeFingerprint"), str)
        or not re.fullmatch(r"[a-f0-9]{64}", data["scopeFingerprint"])
    ):
        raise ReportingUnavailable("Invalid reporting actor/scope")
    if not all(
        isinstance(item, dict)
        and isinstance(item.get("id"), str)
        and re.fullmatch(r"[a-f0-9]{24}", item["id"])
        and isinstance(item.get("name"), str)
        and isinstance(item.get("code"), str)
        for item in data["courses"]
    ):
        raise ReportingUnavailable("Invalid reporting course scope")
    if (
        len({item["id"] for item in data["courses"]}) != len(data["courses"])
        or len(data["courses"]) > 5000
    ):
        raise ReportingUnavailable("Invalid reporting course scope")
    if course_id and [item["id"] for item in data["courses"]] != [course_id]:
        raise ReportingUnavailable("Invalid reporting course selector")
    return data


class FeedbackReviewService:
    def __init__(self, database):
        self.database = database

    @staticmethod
    def sources_view(raw: list) -> tuple[list[dict], str]:
        """Project historical citation labels only, never raw snippets/URLs/storage fields."""
        sources, labels = [], []
        for item in raw[:20]:
            if not isinstance(item, dict):
                continue

            def text(key, limit, item=item):
                return item[key][:limit] if isinstance(item.get(key), str) else None

            first = item.get("pageFrom")
            last = item.get("pageTo")
            first = first if type(first) is int and first > 0 else None
            last = (
                last
                if type(last) is int and last > 0 and (first is None or last >= first)
                else None
            )
            source = {
                "documentId": text("documentId", 128),
                "documentName": text("documentName", 512),
                "citationId": text("citationId", 128),
                "pageFrom": first,
                "pageTo": last,
            }
            sources.append(source)
            label = source["documentName"] or "Tài liệu chưa có tên"
            if first is not None:
                label += (
                    f" (tr. {first}"
                    + (f"–{last}" if last is not None and last != first else "")
                    + ")"
                )
            if label not in labels:
                labels.append(label)
        return sources, "; ".join(labels) if labels else "Chưa có nguồn trích dẫn"

    async def read(
        self,
        scope: dict,
        *,
        q: str = "",
        rating: str | None = None,
        start: datetime | None = None,
        end: datetime | None = None,
        page: int = 1,
        page_size: int = 20,
        feedback_id: str | None = None,
        student: str = "",
        include_items: bool = True,
    ) -> dict[str, Any]:
        if (
            len(q) > 100
            or len(student) > 100
            or not 1 <= page <= 10000
            or not 1 <= page_size <= 100
        ):
            raise ValidationException("Invalid feedback pagination/search")
        if any(value and value.tzinfo is None for value in (start, end)):
            raise ValidationException("Explicit timezone required")
        if start and end and start >= end:
            raise ValidationException("from must be before to")
        if rating is not None and rating not in {"positive", "negative"}:
            raise ValidationException("Invalid feedback rating")
        if feedback_id is not None and (not feedback_id or len(feedback_id) > 128):
            raise ValidationException("Invalid feedback selector")
        q, student = q.strip(), student.strip()
        course_map = {item["id"]: item for item in scope["courses"]}
        match: dict[str, Any] = {
            "tenantId": scope["tenantId"],
            "reviewVisible": True,
            "reviewSnapshot.version": 2,
            "reviewCourseId": {"$in": list(course_map)},
            "reviewSnapshot": {"$type": "object"},
            "reviewSnapshot.question": {"$type": "string"},
            "reviewSnapshot.answer": {"$type": "string"},
            "reviewSnapshot.student": {"$type": "string"},
            "reviewSnapshot.sources": {"$type": "array"},
            "rating": {"$in": ["positive", "negative"]},
            "createdAt": {"$type": "date"},
        }
        if rating:
            match["rating"] = rating
        if feedback_id:
            match["_id"] = feedback_id
        if student:
            match["reviewSnapshot.student"] = {
                "$regex": re.escape(student),
                "$options": "i",
            }
        if start or end:
            match["createdAt"].update(
                {**({"$gte": start} if start else {}), **({"$lt": end} if end else {})}
            )
        if q:
            expression = {"$regex": re.escape(q), "$options": "i"}
            match["$or"] = [
                {"reviewSnapshot.question": expression},
                {"reviewSnapshot.student": expression},
                {
                    "reviewCourseId": {
                        "$in": [
                            key
                            for key, item in course_map.items()
                            if q.lower()
                            in (item.get("name", "") + item.get("code", "")).lower()
                        ]
                    }
                },
            ]
        pipeline = [
            {"$match": match},
            {
                "$lookup": {
                    "from": "conversations",
                    "let": {
                        "parentId": "$conversationId",
                        "tenant": "$tenantId",
                        "owner": "$ownerUserId",
                        "course": "$reviewCourseId",
                    },
                    "pipeline": [
                        {
                            "$match": {
                                "$expr": {
                                    "$and": [
                                        {"$eq": ["$_id", "$$parentId"]},
                                        {"$eq": ["$tenantId", "$$tenant"]},
                                        {"$eq": ["$ownerUserId", "$$owner"]},
                                        {"$eq": ["$status", "active"]},
                                        {"$eq": ["$courseId", "$$course"]},
                                        {"$eq": ["$sourceScope", "course_only"]},
                                    ]
                                }
                            }
                        },
                        {"$project": {"_id": 1}},
                    ],
                    "as": "parent",
                }
            },
            {"$match": {"parent.0": {"$exists": True}}},
            {
                "$facet": {
                    **(
                        {
                            "items": [
                                {"$sort": {"createdAt": -1, "_id": -1}},
                                {"$skip": (page - 1) * page_size},
                                {"$limit": page_size},
                            ]
                        }
                        if include_items
                        else {}
                    ),
                    "counts": [{"$group": {"_id": "$rating", "count": {"$sum": 1}}}],
                    "needsReview": [
                        {"$match": {"needsReview": True}},
                        {"$count": "count"},
                    ],
                }
            },
        ]
        rows = await (await self.database["feedback"].aggregate(pipeline)).to_list(
            length=1
        )
        result = rows[0] if rows else {"items": [], "counts": []}
        counts = {item["_id"]: item["count"] for item in result["counts"]}
        flagged = result.get("needsReview") or [{"count": 0}]
        total = sum(counts.values())
        items = []
        for item in result.get("items", []):
            snapshot = item["reviewSnapshot"]
            sources, source = self.sources_view(snapshot["sources"])
            items.append(
                {
                    "id": item["_id"],
                    "courseId": item["reviewCourseId"],
                    "course": course_map[item["reviewCourseId"]]["name"],
                    "student": snapshot["student"][:128],
                    "question": snapshot["question"][:8000],
                    "answer": snapshot["answer"][:16000],
                    "sources": sources,
                    "source": source,
                    "rating": item["rating"],
                    "category": item["reason"][:255]
                    if isinstance(item.get("reason"), str) and item["reason"]
                    else "unknown",
                    "reason": item["reason"][:255]
                    if isinstance(item.get("reason"), str)
                    else None,
                    "comment": item["comment"][:2000]
                    if isinstance(item.get("comment"), str)
                    else None,
                    "createdAt": item["createdAt"],
                    "updatedAt": item.get("updatedAt")
                    if isinstance(item.get("updatedAt"), datetime)
                    else None,
                    "sharedAt": snapshot.get("sharedAt")
                    if isinstance(snapshot.get("sharedAt"), datetime)
                    else None,
                }
            )
        total_pages = (total + page_size - 1) // page_size
        return {
            "items": items,
            "page": page,
            "pageSize": page_size,
            "total": total,
            "totalPages": total_pages,
            "hasNextPage": page < total_pages,
            "hasPreviousPage": total > 0 and page > 1,
            "positive": counts.get("positive", 0),
            "negative": counts.get("negative", 0),
            "positiveRate": counts.get("positive", 0) / total if total else None,
            "needsReview": flagged[0]["count"],
            "scopeFingerprint": scope["scopeFingerprint"],
            "asOf": datetime.now(UTC).isoformat(),
        }
