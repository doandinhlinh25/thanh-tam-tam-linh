"""Chat-owned evaluation persistence; short transactions never include model calls."""

import hashlib
import json
import re
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError, PyMongoError

from app.core.exceptions import (
    ConflictException,
    NotFoundException,
    QuotaExceededException,
    ValidationException,
)
from app.services.evaluation_metrics import score_case, summarize
from app.services.feedback_review_service import ReportingUnavailable

ACTIVE = ("queued", "running")


def now():
    value = datetime.now(UTC)
    return value.replace(microsecond=value.microsecond // 1000 * 1000)


def fingerprint(value):
    return hashlib.sha256(
        json.dumps(
            value, sort_keys=True, separators=(",", ":"), ensure_ascii=False
        ).encode()
    ).hexdigest()


def keyed_id(prefix, tenant, actor, key):
    if not re.fullmatch(r"[A-Za-z0-9._:-]{8,128}", key or ""):
        raise ValidationException("A valid Idempotency-Key is required")
    return prefix + fingerprint([tenant, actor, key])


def public_set(row, detail=True):
    keys = ("name", "tenantId", "courseId", "revision", "createdAt", "updatedAt")
    result = {
        "id": row["_id"],
        **{key: row[key] for key in keys},
        "questionCount": len(row["questions"]),
    }
    if detail:
        result["questions"] = row["questions"]
    return result


def public_run(row, detail=True):
    keys = (
        "tenantId",
        "courseId",
        "setId",
        "setName",
        "setRevision",
        "status",
        "nextIndex",
        "createdAt",
        "updatedAt",
    )
    result = {
        "id": row["_id"],
        **{key: row[key] for key in keys},
        "summary": summarize(row["cases"]),
        "leaseExpired": bool(row.get("leaseUntil") and row["leaseUntil"] <= now()),
        "executionMode": "authenticated_advance",
        "progress": round(100 * row["nextIndex"] / len(row["cases"]), 2),
    }
    if detail:
        result["cases"] = row["cases"]
    return result


class EvaluationRepository:
    def __init__(self, uow):
        self.uow = uow
        self.db = uow.database
        self.sets = self.db["evaluation_sets"]
        self.runs = self.db["evaluation_runs"]
        self.guards = self.db["evaluation_guards"]
        self.budgets = self.db["evaluation_budgets"]

    async def tx(self, operation):
        for attempt in range(4):
            await self.uow.begin()
            try:
                result = await operation(self.uow.session)
                await self.uow.commit()
                return result
            except (DuplicateKeyError, PyMongoError) as error:
                await self.uow.rollback()
                retryable = isinstance(error, DuplicateKeyError) or any(
                    error.has_error_label(label)
                    for label in (
                        "TransientTransactionError",
                        "UnknownTransactionCommitResult",
                    )
                )
                if not retryable or attempt == 3:
                    raise ReportingUnavailable(
                        "Evaluation storage transaction is unavailable"
                    ) from None
            except BaseException:
                await self.uow.rollback()
                raise

    @staticmethod
    def questions(inputs, existing=None):
        allowed = {q["id"] for q in existing or []}
        result = []
        seen = set()
        for q in inputs:
            value = q.model_dump() if hasattr(q, "model_dump") else dict(q)
            identifier = value.get("id")
            if identifier and identifier not in allowed:
                raise ValidationException("Question ID does not belong to this set")
            identifier = identifier or "evq-" + uuid4().hex
            if identifier in seen:
                raise ValidationException("Duplicate question ID")
            seen.add(identifier)
            value["id"] = identifier
            sources = value.get("expectedSources", [])
            if len({(s["documentId"], s.get("chunkId")) for s in sources}) != len(
                sources
            ):
                raise ValidationException("Duplicate expected source")
            result.append(value)
        return result

    async def get_set(self, tenant, identifier, session=None):
        row = await self.sets.find_one(
            {"_id": identifier, "tenantId": tenant, "deleted": False}, session=session
        )
        if not row:
            raise NotFoundException("Evaluation set not found")
        return row

    async def get_run(self, tenant, identifier, session=None):
        row = await self.runs.find_one(
            {"_id": identifier, "tenantId": tenant}, session=session
        )
        if not row:
            raise NotFoundException("Evaluation run not found")
        return row

    async def create_set(self, tenant, actor, payload, key):
        identifier = keyed_id("evs-", tenant, actor, key)
        signature = fingerprint(payload.model_dump())

        async def create(session):
            existing = await self.sets.find_one({"_id": identifier}, session=session)
            if existing:
                if existing["requestSignature"] != signature or existing["deleted"]:
                    raise ConflictException("Idempotency key has already been used")
                return existing
            row = {
                "_id": identifier,
                "tenantId": tenant,
                "courseId": payload.courseId,
                "createdBy": actor,
                "name": payload.name,
                "questions": self.questions(payload.questions),
                "revision": 1,
                "deleted": False,
                "requestSignature": signature,
                "createdAt": now(),
                "updatedAt": now(),
            }
            await self.sets.insert_one(row, session=session)
            return row

        return await self.tx(create)

    async def update_set(self, tenant, identifier, payload):
        async def edit(session):
            row = await self.get_set(tenant, identifier, session)
            if row["revision"] != payload.revision:
                raise ConflictException("Evaluation set revision changed")
            result = await self.sets.find_one_and_update(
                {
                    "_id": identifier,
                    "tenantId": tenant,
                    "revision": payload.revision,
                    "deleted": False,
                },
                {
                    "$set": {
                        "name": payload.name,
                        "questions": self.questions(
                            payload.questions, row["questions"]
                        ),
                        "updatedAt": now(),
                    },
                    "$inc": {"revision": 1},
                },
                session=session,
                return_document=ReturnDocument.AFTER,
            )
            if not result:
                raise ConflictException("Evaluation set revision changed")
            return result

        return await self.tx(edit)

    async def delete_set(self, tenant, identifier, revision):
        result = await self.sets.update_one(
            {
                "_id": identifier,
                "tenantId": tenant,
                "revision": revision,
                "deleted": False,
            },
            {"$set": {"deleted": True, "updatedAt": now()}, "$inc": {"revision": 1}},
        )
        if not result.modified_count:
            raise ConflictException("Evaluation set revision changed")

    async def page(self, kind, tenant, courses, page, page_size, *, q="", set_id=None):
        if not 1 <= page <= 10000 or not 1 <= page_size <= 100 or len(q) > 100:
            raise ValidationException("Invalid pagination/search")
        collection = self.sets if kind == "sets" else self.runs
        match = {"tenantId": tenant, "courseId": {"$in": courses}}
        if kind == "sets":
            match["deleted"] = False
            if q:
                match["name"] = {"$regex": re.escape(q.strip()), "$options": "i"}
        elif set_id:
            match["setId"] = set_id
        # Keep large snapshots out of the single BSON document produced by $facet.
        fields = (
            (
                "name",
                "tenantId",
                "courseId",
                "revision",
                "createdAt",
                "updatedAt",
                "questions.id",
            )
            if kind == "sets"
            else (
                "tenantId",
                "courseId",
                "setId",
                "setName",
                "setRevision",
                "status",
                "nextIndex",
                "createdAt",
                "updatedAt",
                "leaseUntil",
                "cases.status",
                "cases.metrics.values",
            )
        )
        projection = {"_id": 1, **{field: 1 for field in fields}}
        cursor = await collection.aggregate(
            [
                {"$match": match},
                {
                    "$facet": {
                        "items": [
                            {"$sort": {"createdAt": -1, "_id": -1}},
                            {"$skip": (page - 1) * page_size},
                            {"$limit": page_size},
                            {"$project": projection},
                        ],
                        "count": [{"$count": "total"}],
                    }
                },
            ]
        )
        rows = await cursor.to_list(length=1)
        data = rows[0] if rows else {"items": [], "count": []}
        total = data["count"][0]["total"] if data["count"] else 0
        project = public_set if kind == "sets" else public_run
        return {
            "items": [project(row, False) for row in data["items"]],
            "total": total,
            "page": page,
            "pageSize": page_size,
            "totalPages": (total + page_size - 1) // page_size,
        }

    async def start(self, tenant, actor, set_row, revision, key):
        identifier = keyed_id("evr-", tenant, actor, key)
        signature = fingerprint([set_row["_id"], revision])
        guard_id = tenant + ":" + set_row["courseId"]

        async def start(session):
            existing = await self.runs.find_one({"_id": identifier}, session=session)
            if existing:
                if existing["requestSignature"] != signature:
                    raise ConflictException("Idempotency key has already been used")
                return existing
            source = await self.get_set(tenant, set_row["_id"], session)
            if source["revision"] != revision:
                raise ConflictException("Evaluation set revision changed")
            if not source["questions"]:
                raise ValidationException(
                    "An evaluation set needs at least one question"
                )
            # Conflict with concurrent edit/delete, rather than snapshot-read write skew.
            await self.sets.update_one(
                {
                    "_id": source["_id"],
                    "tenantId": tenant,
                    "revision": revision,
                    "deleted": False,
                },
                {"$inc": {"runFence": 1}},
                session=session,
            )
            guard = await self.guards.find_one({"_id": guard_id}, session=session)
            if guard and guard.get("activeRunId"):
                active = await self.runs.find_one(
                    {"_id": guard["activeRunId"]}, session=session
                )
                if active and active["status"] in ACTIVE:
                    if active["updatedAt"] > now() - timedelta(minutes=15):
                        raise ConflictException(
                            "This course already has an active evaluation run"
                        )
                    await self.runs.update_one(
                        {"_id": active["_id"], "status": {"$in": list(ACTIVE)}},
                        {
                            "$set": {"status": "interrupted", "updatedAt": now()},
                            "$unset": {"leaseToken": "", "leaseUntil": ""},
                        },
                        session=session,
                    )
            await self.guards.update_one(
                {"_id": guard_id},
                {"$set": {"activeRunId": identifier}},
                upsert=True,
                session=session,
            )
            row = {
                "_id": identifier,
                "tenantId": tenant,
                "courseId": source["courseId"],
                "setId": source["_id"],
                "setName": source["name"],
                "setRevision": revision,
                "startedBy": actor,
                "status": "queued",
                "nextIndex": 0,
                "requestSignature": signature,
                "createdAt": now(),
                "updatedAt": now(),
                "cases": [
                    {"question": q, "status": "pending"} for q in source["questions"]
                ],
            }
            await self.runs.insert_one(row, session=session)
            return row

        return await self.tx(start)

    async def claim(self, tenant, identifier, expected_index, daily_limit):
        token = uuid4().hex

        async def claim(session):
            row = await self.get_run(tenant, identifier, session)
            if row.get("leaseToken") == token:
                return row, token
            if row["status"] not in ACTIVE or expected_index < row["nextIndex"]:
                return row, None
            if expected_index != row["nextIndex"]:
                raise ConflictException("Evaluation progress changed")
            if row.get("leaseToken"):
                if row["leaseUntil"] > now():
                    raise ConflictException("Evaluation case is already running")
                failure = {
                    "status": "error",
                    "errorCode": "CASE_INTERRUPTED",
                    "answer": None,
                }
                failure["metrics"] = score_case(
                    row["cases"][expected_index]["question"], failure
                )
                return await self._finish(
                    row, row["leaseToken"], failure, session
                ), None
            # Reserve a call before external I/O; failed/ambiguous calls are not refunded.
            budget_id = tenant + ":" + now().strftime("%Y-%m-%d")
            budget = await self.budgets.find_one({"_id": budget_id}, session=session)
            if budget and budget["calls"] >= daily_limit:
                error = QuotaExceededException("Evaluation daily call budget exceeded")
                error.error_code = "EVALUATION_CASE_BUDGET_EXCEEDED"
                error.retry_after_seconds = max(
                    1,
                    int(
                        (
                            (now() + timedelta(days=1)).replace(
                                hour=0, minute=0, second=0, microsecond=0
                            )
                            - now()
                        ).total_seconds()
                    ),
                )
                raise error
            await self.budgets.update_one(
                {"_id": budget_id},
                {"$inc": {"calls": 1}, "$setOnInsert": {"tenantId": tenant}},
                upsert=True,
                session=session,
            )
            await self.runs.update_one(
                {"_id": identifier, "tenantId": tenant},
                {
                    "$set": {
                        "status": "running",
                        "leaseToken": token,
                        "leaseUntil": now() + timedelta(seconds=50),
                        "updatedAt": now(),
                    }
                },
                session=session,
            )
            return await self.get_run(tenant, identifier, session), token

        return await self.tx(claim)

    async def _finish(self, row, token, result, session):
        index = row["nextIndex"]
        if row["status"] not in ACTIVE or row.get("leaseToken") != token:
            return row
        next_index = index + 1
        statuses = [c["status"] for c in row["cases"][:index]] + [result["status"]]
        status = (
            "queued"
            if next_index < len(row["cases"])
            else ("completed_with_errors" if "error" in statuses else "completed")
        )
        await self.runs.update_one(
            {
                "_id": row["_id"],
                "tenantId": row["tenantId"],
                "leaseToken": token,
                "status": {"$in": list(ACTIVE)},
            },
            {
                "$set": {
                    f"cases.{index}": {
                        **result,
                        "question": row["cases"][index]["question"],
                    },
                    "nextIndex": next_index,
                    "status": status,
                    "updatedAt": now(),
                },
                "$unset": {"leaseToken": "", "leaseUntil": ""},
            },
            session=session,
        )
        if status not in ACTIVE:
            await self.guards.update_one(
                {
                    "_id": row["tenantId"] + ":" + row["courseId"],
                    "activeRunId": row["_id"],
                },
                {"$set": {"activeRunId": None}},
                session=session,
            )
        return await self.get_run(row["tenantId"], row["_id"], session)

    async def finish(self, tenant, identifier, token, result):
        async def finish(session):
            row = await self.get_run(tenant, identifier, session)
            if row.get("leaseUntil") and row["leaseUntil"] <= now():
                result_value = {
                    "status": "error",
                    "errorCode": "CASE_INTERRUPTED",
                    "answer": None,
                }
                result_value["metrics"] = score_case(
                    row["cases"][row["nextIndex"]]["question"], result_value
                )
            else:
                result_value = result
            return await self._finish(row, token, result_value, session)

        return await self.tx(finish)

    async def cancel(self, tenant, identifier):
        async def cancel(session):
            row = await self.get_run(tenant, identifier, session)
            if row["status"] not in ACTIVE:
                return row
            await self.runs.update_one(
                {"_id": identifier, "tenantId": tenant},
                {
                    "$set": {"status": "cancelled", "updatedAt": now()},
                    "$unset": {"leaseToken": "", "leaseUntil": ""},
                },
                session=session,
            )
            await self.guards.update_one(
                {"_id": tenant + ":" + row["courseId"], "activeRunId": identifier},
                {"$set": {"activeRunId": None}},
                session=session,
            )
            return await self.get_run(tenant, identifier, session)

        return await self.tx(cancel)
