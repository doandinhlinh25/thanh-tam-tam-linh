"""Real Mongo privacy/read-view tests. No worker/vector completion is mocked as E2E."""
from datetime import UTC, datetime, timedelta
from uuid import uuid4
import pytest
from app.core.exceptions import ValidationException
from app.services.feedback_service import FeedbackService
from app.services.feedback_review_service import FeedbackReviewService

TENANT = "a" * 24
COURSE = "b" * 24
OWNER = "c" * 24


def test_review_http_error_codes_and_cache_policy(monkeypatch):
    from types import SimpleNamespace
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from pydantic import SecretStr
    from app.api.error_handlers import register_error_handlers
    from app.api.controllers import feedback_review_controller as controller
    from app.dependencies import get_uow

    app = FastAPI()
    register_error_handlers(app)
    app.include_router(controller.router)
    app.state.settings = SimpleNamespace(FEEDBACK_REVIEW_ENABLED=False,
                                        CHAT_REPORTING_TOKEN=SecretStr("review-http-fixture-secret-32-characters"))
    app.dependency_overrides[get_uow] = lambda: SimpleNamespace(database=None)
    with TestClient(app) as client:
        path = f"/api/v1/tenants/{TENANT}/feedback"
        disabled = client.get(path)
        assert disabled.status_code == 403
        assert disabled.json()["error"]["errorCode"] == "FEATURE_DISABLED"
        assert disabled.headers["cache-control"] == "no-store"
        app.state.settings.FEEDBACK_REVIEW_ENABLED = True
        invalid = client.get(path + "?page=0")
        assert invalid.status_code == 400
        assert invalid.json()["error"]["errorCode"] == "VALIDATION_FAILED"
        assert invalid.headers["cache-control"] == "no-store"
        denied = client.post("/internal/reporting/summary", json={"tenantId": TENANT})
        assert denied.status_code == 401
        assert denied.json()["error"]["errorCode"] == "SERVICE_CREDENTIAL_INVALID"

        async def authorized(*args, **kwargs):
            return scope()

        async def empty(*args, **kwargs):
            return {"items": [], "total": 0}

        monkeypatch.setattr(controller, "reporting_scope", authorized)
        monkeypatch.setattr(controller.FeedbackReviewService, "read", empty)
        result = client.get(path)
        assert result.status_code == 200
        assert result.headers["cache-control"] == "no-store"


async def seed(uow, source="course_only"):
    conversation, question, answer = [uuid4().hex for _ in range(3)]
    now = datetime.now(UTC)
    await uow.database["conversations"].insert_one({"_id": conversation, "tenantId": TENANT, "ownerUserId": OWNER,
        "courseId": COURSE, "sourceScope": source, "status": "active", "revision": 0,
        "createdAt": now, "updatedAt": now})
    await uow.database["messages"].insert_many([
        {"_id": question, "tenantId": TENANT, "ownerUserId": OWNER, "conversationId": conversation,
         "role": "user", "content": "Shared question", "createdAt": now - timedelta(seconds=1)},
        {"_id": answer, "tenantId": TENANT, "ownerUserId": OWNER, "conversationId": conversation,
         "role": "assistant", "content": "Shared answer", "createdAt": now}])
    return conversation, answer


def scope(course=COURSE):
    return {"tenantId": TENANT, "actorId": "d" * 24, "scopeFingerprint": "e" * 64,
            "courses": [{"id": course, "name": "Assigned course", "code": "C01"}]}


@pytest.mark.asyncio
async def test_feedback_consent_legacy_private_opt_in_and_withdraw(mongo_uow):
    uow = mongo_uow
    _, answer = await seed(uow)
    service = FeedbackService(uow.feedbacks, uow.messages, uow)
    review = FeedbackReviewService(uow.database)
    await service.submit_feedback(answer, OWNER, "positive", tenant_id=TENANT)
    assert (await review.read(scope()))["total"] == 0
    await service.submit_feedback(answer, OWNER, "positive", tenant_id=TENANT, share_for_review=True)
    data = await review.read(scope())
    assert data["total"] == 1
    assert data["positive"] == 1
    assert data["items"][0]["question"] == "Shared question"
    assert data["items"][0]["answer"] == "Shared answer"
    assert (await review.read(scope("f" * 24)))["total"] == 0
    assert (await review.read(scope(), q=".*"))["total"] == 0
    await service.submit_feedback(answer, OWNER, "negative", tenant_id=TENANT)
    assert (await review.read(scope()))["negative"] == 1  # omitted choice preserves explicit opt-in
    await service.submit_feedback(answer, OWNER, "negative", tenant_id=TENANT, share_for_review=False)
    assert (await review.read(scope()))["total"] == 0
    stored = await uow.database["feedback"].find_one({"messageId": answer})
    assert stored["reviewSnapshot"] is None


@pytest.mark.asyncio
async def test_feedback_personal_and_deleted_conversations_are_not_reviewable(mongo_uow):
    uow = mongo_uow
    conversation, answer = await seed(uow, "personal_only")
    service = FeedbackService(uow.feedbacks, uow.messages, uow)
    with pytest.raises(ValidationException):
        await service.submit_feedback(answer, OWNER, "positive", tenant_id=TENANT, share_for_review=True)
    await uow.database["conversations"].update_one({"_id": conversation}, {"$set": {"sourceScope": "course_only"}})
    await service.submit_feedback(answer, OWNER, "positive", tenant_id=TENANT, share_for_review=True)
    assert (await FeedbackReviewService(uow.database).read(scope()))["total"] == 1
    await uow.database["conversations"].update_one({"_id": conversation}, {"$set": {"status": "deleted"}})
    assert (await FeedbackReviewService(uow.database).read(scope()))["total"] == 0


@pytest.mark.asyncio
async def test_review_filters_counts_and_pagination_are_scoped(mongo_uow):
    service = FeedbackService(mongo_uow.feedbacks, mongo_uow.messages, mongo_uow)
    now = datetime(2026, 12, 1, tzinfo=UTC)
    ids = []
    for index, rating in enumerate(["positive", "negative", "positive"]):
        _, answer = await seed(mongo_uow)
        await service.submit_feedback(answer, OWNER, rating, tenant_id=TENANT, share_for_review=True)
        stored = await mongo_uow.database["feedback"].find_one({"messageId": answer})
        ids.append(stored["_id"])
        await mongo_uow.database["feedback"].update_one({"_id": stored["_id"]}, {"$set": {
            "createdAt": now + timedelta(days=index), "reviewSnapshot.question": "Question [1]",
            "reviewSnapshot.student": "Học viên Alpha" if index < 2 else "Học viên Beta"}})
    review = FeedbackReviewService(mongo_uow.database)
    first = await review.read(scope(), q=" question [1] ", student=" ALPHA ", page_size=1)
    assert first["total"] == 2 and first["totalPages"] == 2
    assert first["positive"] == 1 and first["negative"] == 1
    assert first["hasNextPage"] is True and first["hasPreviousPage"] is False
    assert first["items"][0]["id"] == ids[1]
    second = await review.read(scope(), student="Alpha", page=2, page_size=1)
    assert second["items"][0]["id"] == ids[0]
    assert second["hasNextPage"] is False and second["hasPreviousPage"] is True
    beyond = await review.read(scope(), student="Alpha", page=3, page_size=1)
    assert beyond["items"] == [] and beyond["total"] == 2
    filtered = await review.read(scope(), rating="negative", start=now + timedelta(days=1), end=now + timedelta(days=2))
    assert filtered["total"] == 1 and filtered["items"][0]["id"] == ids[1]
    assert (await review.read(scope(), student=".*"))["total"] == 0
    assert (await review.read(scope("f" * 24)))["totalPages"] == 0
    with pytest.raises(ValidationException):
        await review.read(scope(), start=now.replace(tzinfo=None), end=now)
    with pytest.raises(ValidationException):
        await review.read(scope(), rating="invalid")
