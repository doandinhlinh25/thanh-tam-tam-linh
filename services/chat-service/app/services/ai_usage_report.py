"""Aggregate existing recorded usage only; quota enforcement remains unchanged."""

from datetime import UTC, datetime, time, timedelta

from app.repositories.mongodb.usage_repository import utc_day_start
from app.services.ai_usage_scope import MANAGERS, MAX_COUNTER, UsageReportError, counter

METRICS = (
    "requestCount",
    "llmCallCount",
    "promptTokens",
    "completionTokens",
    "totalTokens",
    "invalidTokenRecordCount",
    "modelUnavailableRequests",
)


def metrics(row):
    result = {key: row.get(key, 0) for key in METRICS}
    if not all(counter(value) for value in result.values()):
        raise UsageReportError(
            503, "USAGE_DATA_INVALID", "Recorded usage totals exceed supported bounds"
        )
    return result


def token_valid(key):
    return {
        "$and": [
            {"$in": [{"$type": "$" + key}, ["int", "long"]]},
            {"$gte": ["$" + key, 0]},
            {"$lte": ["$" + key, MAX_COUNTER]},
        ]
    }


class UsageReportService:
    def __init__(self, uow):
        self.uow, self.collection = uow, uow.database["model_usage"]

    async def read(self, scope, start, end, model, group_by, page, page_size):
        now = datetime.now(UTC)
        today = utc_day_start(now)
        course_map = {item["id"]: item for item in scope["courses"]}
        match = {
            "tenantId": scope["tenantId"],
            "courseId": {"$in": list(course_map)},
            "createdAt": {
                "$gte": datetime.combine(start, time(), UTC),
                "$lt": datetime.combine(end, time(), UTC),
            },
        }
        scalar_fields = [
            {"$eq": [{"$type": "$tenantId"}, "string"]},
            {"$eq": [{"$type": "$courseId"}, "string"]},
            {"$eq": [{"$type": "$createdAt"}, "date"]},
        ]
        if model is not None:
            match["model"] = model
            # Query equality also matches array elements. A named-model report
            # must only count scalar model fields; malformed rows stay in the
            # unfiltered unknown-model group instead.
            scalar_fields.append({"$eq": [{"$type": "$model"}, "string"]})
        # Mongo query predicates also match array elements. Reporting scope/time
        # is defined by scalar fields, not by malformed legacy array values.
        match["$expr"] = {"$and": scalar_fields}
        normalized = {
            key: {"$cond": [token_valid(key), "$" + key, 0]}
            for key in ("promptTokens", "completionTokens", "totalTokens")
        }
        valid_model = {
            "$cond": [
                {"$eq": [{"$type": "$model"}, "string"]},
                {
                    "$and": [
                        {
                            "$regexMatch": {
                                "input": "$model",
                                "regex": r"^[^\x00-\x1f\x7f]{1,128}$",
                            }
                        },
                        {"$ne": [{"$trim": {"input": "$model"}}, ""]},
                        {"$eq": ["$model", {"$trim": {"input": "$model"}}]},
                    ]
                },
                False,
            ]
        }
        normalized.update(
            {
                "model": {"$cond": [valid_model, "$model", None]},
                "invalid": {
                    "$cond": [
                        {
                            "$and": [
                                token_valid(key)
                                for key in (
                                    "promptTokens",
                                    "completionTokens",
                                    "totalTokens",
                                )
                            ]
                        },
                        0,
                        1,
                    ]
                },
            }
        )
        sums = {
            "requestCount": {"$sum": 1},
            "llmCallCount": {"$sum": {"$cond": [{"$eq": ["$llmCalled", True]}, 1, 0]}},
            **{
                key: {"$sum": "$__usage." + key}
                for key in ("promptTokens", "completionTokens", "totalTokens")
            },
            "invalidTokenRecordCount": {"$sum": "$__usage.invalid"},
            "modelUnavailableRequests": {
                "$sum": {"$cond": [{"$eq": ["$__usage.model", None]}, 1, 0]}
            },
        }
        keys = {
            "day": {
                "$dateToString": {
                    "format": "%Y-%m-%d",
                    "date": "$createdAt",
                    "timezone": "UTC",
                }
            },
            "course": "$courseId",
            "model": "$__usage.model",
        }
        dimensions = (
            ("day", "course", "model")
            if group_by == "day-course-model"
            else (group_by,)
        )
        group = {"_id": {key: keys[key] for key in dimensions}, **sums}
        pipeline = [
            {"$match": match},
            {"$set": {"__usage": normalized}},
            {
                "$facet": {
                    "totals": [{"$group": {"_id": None, **sums}}],
                    "groups": [
                        {"$group": group},
                        {"$sort": {"_id.day": 1, "_id.course": 1, "_id.model": 1}},
                        {"$skip": (page - 1) * page_size},
                        {"$limit": page_size},
                    ],
                    "count": [{"$group": {"_id": group["_id"]}}, {"$count": "value"}],
                }
            },
        ]
        await self.uow.begin()
        try:
            rows = await (
                await self.collection.aggregate(
                    pipeline, session=self.uow.session, maxTimeMS=2500
                )
            ).to_list(length=1)
            raw = rows[0] if rows else {"totals": [], "groups": [], "count": []}
            global_used = None
            if scope["role"] in MANAGERS:
                # Exactly the same filter as the existing Chat limiter (including legacy/future rows).
                global_used = await self.collection.count_documents(
                    {"tenantId": scope["tenantId"], "createdAt": {"$gte": today}},
                    session=self.uow.session,
                    maxTimeMS=2500,
                )
                if not counter(global_used):
                    raise UsageReportError(
                        503, "USAGE_DATA_INVALID", "Invalid current usage count"
                    )
            await self.uow.commit()
        except BaseException:
            await self.uow.rollback()
            raise
        items = []
        for row in raw["groups"]:
            key = row["_id"]
            course_id = key.get("course")
            items.append(
                {
                    "day": key.get("day"),
                    "courseId": course_id,
                    "courseName": course_map[course_id]["name"] if course_id else None,
                    "model": key.get("model"),
                    **metrics(row),
                }
            )
        total = raw["count"][0]["value"] if raw["count"] else 0
        if not counter(total):
            raise UsageReportError(503, "USAGE_DATA_INVALID", "Invalid group count")
        return (
            {
                "tenantId": scope["tenantId"],
                "from": start.isoformat(),
                "to": end.isoformat(),
                "timezone": "UTC",
                "groupBy": group_by,
                "totals": metrics(raw["totals"][0] if raw["totals"] else {}),
                "items": items,
                "page": page,
                "pageSize": page_size,
                "totalGroups": total,
                "totalPages": (total + page_size - 1) // page_size,
                "asOf": now,
                "scopeFingerprint": scope["scopeFingerprint"],
            },
            global_used,
            today,
        )


def quota_view(scope, used, today, limit):
    if scope["role"] not in MANAGERS:
        return None
    snapshot = scope["quota"]
    # The report/Chat analytics day stays UTC; Tenant reservations carry their own
    # Vietnam day/reset. Compare UTC asOf to avoid mixing stale reporting days.
    snapshot_day = (
        datetime.fromisoformat(snapshot["asOf"]).astimezone(UTC).date().isoformat()
        if snapshot["source"] == "tenant.chat_quota_daily"
        else snapshot["day"]
    )
    if snapshot_day != today.date().isoformat():
        raise UsageReportError(409, "SCOPE_CHANGED", "Quota day changed; retry report")
    if type(limit) is not int or not 0 <= limit <= MAX_COUNTER:
        raise UsageReportError(
            503, "USAGE_DATA_INVALID", "Invalid Chat quota configuration"
        )
    return {
        "scope": "tenant",
        "day": today.date().isoformat(),
        "resetAt": today + timedelta(days=1),
        "chatRuntime": {
            "enabled": limit > 0,
            "limit": limit if limit > 0 else None,
            "used": used,
            "remaining": max(0, limit - used) if limit > 0 else None,
            "source": "chat.model_usage",
        },
        "tenantReservations": scope["quota"],
        "perCourseOrModelLimits": False,
        "historicalLimitSnapshots": False,
    }
