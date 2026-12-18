"""Public Chat authorization boundary tests with a deterministic Tenant fake."""

from unittest.mock import AsyncMock

import httpx
import pytest

from app.ai.pipeline import PipelineResult
from app.api.controllers.chat_controller import get_chat_service
from app.api.controllers.conversation_controller import get_conversation_service
from app.api.controllers.feedback_controller import get_feedback_service
from app.dependencies import (
    get_delegation_issue_context,
    get_tenant_authorization_client,
)
from app.integrations.auth_actor_delegation.context import DelegationIssueContext
from app.integrations.tenant_authorization.errors import course_access_denied
from app.integrations.tenant_authorization.schemas import (
    ContextSuccess,
    CourseAuthorizationSuccess,
)
from app.main import app

TENANT = "b" * 24
USER = "a" * 24
COURSE = "c" * 24
ORIGIN = "http://localhost:3000"


class FakeTenantAuthorizationClient:
    def __init__(self) -> None:
        self.context_calls: list[dict] = []
        self.course_calls: list[dict] = []
        self.context_tenant_id = TENANT
        self.context_user_id = USER
        self.csrf_verified = True
        self.course_user_id = USER
        self.course_tenant_id = TENANT
        self.context_error = None
        self.course_error = None

    async def resolve_context(self, **kwargs):
        self.context_calls.append(kwargs)
        if self.context_error:
            raise self.context_error
        return ContextSuccess.model_validate(
            {
                "code": "success",
                "successful": True,
                "data": {
                    "allowed": True,
                    "userId": self.context_user_id,
                    "tenantId": self.context_tenant_id,
                    "role": "student",
                    "csrfVerified": self.csrf_verified,
                },
            }
        )

    async def check_course(self, **kwargs):
        self.course_calls.append(kwargs)
        if self.course_error:
            raise self.course_error
        return CourseAuthorizationSuccess.model_validate(
            {
                "code": "success",
                "successful": True,
                "data": {
                    "allowed": True,
                    "userId": self.course_user_id,
                    "tenantId": self.course_tenant_id,
                },
            }
        )


class RawCookieHeaderCapture:
    """Capture raw ASGI Cookie fields to prove the test transport preserves them."""

    def __init__(self, application):
        self.application = application
        self.cookie_headers: list[list[bytes]] = []

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            self.cookie_headers.append(
                [value for name, value in scope["headers"] if name.lower() == b"cookie"]
            )
        await self.application(scope, receive, send)


@pytest.fixture
def tenant_fake():
    fake = FakeTenantAuthorizationClient()
    app.dependency_overrides[get_tenant_authorization_client] = lambda: fake
    app.dependency_overrides[get_delegation_issue_context] = lambda course_id: (
        DelegationIssueContext(
            tenant_id=TENANT,
            course_id=course_id,
            actor_user_id=USER,
            request_id="synthetic-request",
            session_cookie="tokenAdmin=synthetic",
            csrf_token="synthetic-csrf",
        )
    )
    app.dependency_overrides.pop(get_chat_service, None)
    app.dependency_overrides.pop(get_conversation_service, None)
    app.dependency_overrides.pop(get_feedback_service, None)
    yield fake
    app.dependency_overrides.clear()


def read_headers(user_cookie: str = "session") -> dict[str, str]:
    return {"X-Tenant-Id": TENANT, "Cookie": f"tokenAdmin={user_cookie}"}


def mutation_headers(user_cookie: str = "session") -> dict[str, str]:
    return {
        **read_headers(user_cookie),
        "Origin": ORIGIN,
        "X-CSRF-Token": "csrf-proof",
    }


@pytest.mark.asyncio
async def test_course_chat_fails_closed_without_trusted_identity(tenant_fake):
    service = AsyncMock()
    app.dependency_overrides[get_chat_service] = lambda: service
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.post(
            f"/api/v1/courses/{COURSE}/chat",
            json={"question": "question"},
            headers={"X-Tenant-Id": TENANT, "X-User-Id": "forged-user"},
        )

    assert response.status_code == 401
    assert tenant_fake.context_calls == []
    assert tenant_fake.course_calls == []
    service.answer_question.assert_not_awaited()


@pytest.mark.asyncio
async def test_course_chat_uses_verified_identity_and_exact_chat_action(tenant_fake):
    service = AsyncMock()
    service.answer_question.return_value = PipelineResult(
        result_state="answered", answer="ok", citations=[], metadata={}
    )
    app.dependency_overrides[get_chat_service] = lambda: service

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.post(
            f"/api/v1/courses/{COURSE}/chat",
            json={"question": "question"},
            headers={
                **mutation_headers("verified-session"),
                "X-User-Id": "forged-user",
            },
        )

    assert response.status_code == 200
    assert tenant_fake.context_calls == [
        {
            "tenant_id": TENANT,
            "session_cookie": "tokenAdmin=verified-session",
            "csrf_token": "csrf-proof",
        }
    ]
    assert tenant_fake.course_calls == [
        {
            "tenant_id": TENANT,
            "course_id": COURSE,
            "action": "chat:ask",
            "session_cookie": "tokenAdmin=verified-session",
        }
    ]
    call_context = service.answer_question.await_args.kwargs["context"]
    assert call_context.user_id == USER
    assert call_context.tenant_id == TENANT
    assert call_context.course_id == COURSE


@pytest.mark.asyncio
async def test_invalid_course_id_is_rejected_before_tenant_or_chat(tenant_fake):
    service = AsyncMock()
    app.dependency_overrides[get_chat_service] = lambda: service
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.post(
            "/api/v1/courses/course-not-an-object-id/chat",
            json={"question": "question"},
            headers=mutation_headers(),
        )

    assert response.status_code == 400
    assert tenant_fake.context_calls == []
    assert tenant_fake.course_calls == []
    service.answer_question.assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "header_changes,expected_code",
    [
        ({"Origin": None}, "ORIGIN_INVALID"),
        ({"Origin": "null"}, "ORIGIN_INVALID"),
        ({"Origin": "https://attacker.invalid"}, "ORIGIN_INVALID"),
        ({"X-CSRF-Token": None}, "CSRF_INVALID"),
        ({"X-CSRF-Token": ""}, "CSRF_INVALID"),
        ({"Cookie": None}, "SESSION_INVALID"),
        ({"Cookie": "tokenAdmin=one; tokenAdmin=two"}, "VALIDATION_ERROR"),
        ({"X-Tenant-Id": None}, "VALIDATION_ERROR"),
        ({"X-Tenant-Id": "not-an-object-id"}, "VALIDATION_ERROR"),
    ],
)
async def test_mutation_boundary_rejects_invalid_headers_before_authority(
    tenant_fake, header_changes, expected_code
):
    service = AsyncMock()
    app.dependency_overrides[get_chat_service] = lambda: service
    headers = mutation_headers()
    for key, value in header_changes.items():
        if value is None:
            headers.pop(key, None)
        else:
            headers[key] = value
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.post(
            f"/api/v1/courses/{COURSE}/chat",
            json={"question": "question"},
            headers=headers,
        )

    assert response.status_code in {400, 401, 403}
    assert response.json()["error"]["errorCode"] == expected_code
    assert tenant_fake.context_calls == []
    assert tenant_fake.course_calls == []
    service.answer_question.assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "duplicates,expected_status,expected_code",
    [
        ([("X-Tenant-Id", TENANT), ("X-Tenant-Id", TENANT)], 400, "VALIDATION_ERROR"),
        ([("Origin", ORIGIN), ("Origin", ORIGIN)], 403, "ORIGIN_INVALID"),
        ([("X-CSRF-Token", "one"), ("X-CSRF-Token", "two")], 403, "CSRF_INVALID"),
    ],
)
async def test_duplicate_boundary_headers_are_rejected(
    tenant_fake, duplicates, expected_status, expected_code
):
    service = AsyncMock()
    app.dependency_overrides[get_chat_service] = lambda: service
    headers = list(mutation_headers().items()) + duplicates
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.post(
            f"/api/v1/courses/{COURSE}/chat",
            json={"question": "question"},
            headers=headers,
        )

    assert response.status_code == expected_status
    assert response.json()["error"]["errorCode"] == expected_code
    assert tenant_fake.context_calls == []
    service.answer_question.assert_not_awaited()


@pytest.mark.asyncio
async def test_context_tenant_mismatch_fails_closed_before_course_or_chat(tenant_fake):
    tenant_fake.context_tenant_id = "d" * 24
    service = AsyncMock()
    app.dependency_overrides[get_chat_service] = lambda: service
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.post(
            f"/api/v1/courses/{COURSE}/chat",
            json={"question": "question"},
            headers=mutation_headers(),
        )

    assert response.status_code == 502
    assert tenant_fake.course_calls == []
    service.answer_question.assert_not_awaited()


@pytest.mark.asyncio
async def test_csrf_false_from_tenant_denies_before_course_or_chat(tenant_fake):
    tenant_fake.csrf_verified = False
    service = AsyncMock()
    app.dependency_overrides[get_chat_service] = lambda: service
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.post(
            f"/api/v1/courses/{COURSE}/chat",
            json={"question": "question"},
            headers=mutation_headers(),
        )

    assert response.status_code == 403
    assert response.json()["error"]["errorCode"] == "CSRF_INVALID"
    assert tenant_fake.course_calls == []
    service.answer_question.assert_not_awaited()


@pytest.mark.asyncio
async def test_course_authority_denial_prevents_chat_call(tenant_fake):
    tenant_fake.course_error = course_access_denied()
    service = AsyncMock()
    app.dependency_overrides[get_chat_service] = lambda: service
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.post(
            f"/api/v1/courses/{COURSE}/chat",
            json={"question": "question"},
            headers=mutation_headers(),
        )

    assert response.status_code == 403
    assert response.json()["error"]["errorCode"] == "COURSE_ACCESS_DENIED"
    service.answer_question.assert_not_awaited()


@pytest.mark.asyncio
async def test_course_check_identity_mismatch_fails_closed_before_chat(tenant_fake):
    tenant_fake.course_user_id = "d" * 24
    service = AsyncMock()
    app.dependency_overrides[get_chat_service] = lambda: service
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.post(
            f"/api/v1/courses/{COURSE}/chat",
            json={"question": "question"},
            headers=mutation_headers(),
        )

    assert response.status_code == 502
    service.answer_question.assert_not_awaited()


@pytest.mark.asyncio
async def test_read_only_conversation_context_needs_no_origin_or_csrf(tenant_fake):
    tenant_fake.csrf_verified = False
    service = AsyncMock()
    service.list_conversations.return_value = {
        "successful": True,
        "data": {"items": [], "next_cursor": None},
        "error": None,
    }
    app.dependency_overrides[get_conversation_service] = lambda: service
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.get(
            "/api/v1/conversations", headers=read_headers("get-session")
        )

    assert response.status_code == 200
    assert tenant_fake.context_calls[0]["csrf_token"] is None
    assert tenant_fake.course_calls == []
    assert service.list_conversations.await_args.kwargs["user_id"] == USER


@pytest.mark.asyncio
async def test_delete_and_feedback_require_mutation_gate_before_service(tenant_fake):
    conversation_service = AsyncMock()
    feedback_service = AsyncMock()
    app.dependency_overrides[get_conversation_service] = lambda: conversation_service
    app.dependency_overrides[get_feedback_service] = lambda: feedback_service
    headers = mutation_headers()
    headers.pop("X-CSRF-Token")
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        delete = await client.delete(
            "/api/v1/conversations/conversation-1", headers=headers
        )
        feedback = await client.post(
            "/api/v1/messages/message-1/feedback",
            json={"rating": "positive"},
            headers=headers,
        )
        legacy = await client.post(
            "/api/v1/feedback",
            json={"message_id": "message-1", "rating": "positive"},
            headers=headers,
        )

    assert [delete.status_code, feedback.status_code, legacy.status_code] == [403] * 3
    conversation_service.delete_conversation.assert_not_awaited()
    feedback_service.submit_feedback.assert_not_awaited()
    assert tenant_fake.context_calls == []


@pytest.mark.asyncio
async def test_personal_chat_checks_browser_boundary_then_returns_403(tenant_fake):
    service = AsyncMock()
    app.dependency_overrides[get_chat_service] = lambda: service
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.post(
            "/api/v1/personal-documents/chat",
            json={"question": "private notes"},
            headers=mutation_headers(),
        )

    assert response.status_code == 403
    assert response.json()["error"]["errorCode"] == "FORBIDDEN"
    assert len(tenant_fake.context_calls) == 1
    assert tenant_fake.course_calls == []
    service.answer_question.assert_not_awaited()


@pytest.mark.asyncio
async def test_duplicate_cookie_fields_fail_before_authority_and_business_routes(
    tenant_fake,
):
    chat_service = AsyncMock()
    conversation_service = AsyncMock()
    feedback_service = AsyncMock()
    app.dependency_overrides[get_chat_service] = lambda: chat_service
    app.dependency_overrides[get_conversation_service] = lambda: conversation_service
    app.dependency_overrides[get_feedback_service] = lambda: feedback_service
    capture = RawCookieHeaderCapture(app)
    headers = [
        ("X-Tenant-Id", TENANT),
        ("Cookie", "tokenAdmin=synthetic-first"),
        ("Cookie", "tokenAdmin=synthetic-second"),
        ("Origin", ORIGIN),
        ("X-CSRF-Token", "csrf-proof"),
    ]
    requests = [
        ("POST", f"/api/v1/courses/{COURSE}/chat", {"question": "question"}),
        ("POST", "/api/v1/personal-documents/chat", {"question": "private"}),
        ("GET", "/api/v1/conversations", None),
        ("GET", "/api/v1/conversations/conversation-1", None),
        ("DELETE", "/api/v1/conversations/conversation-1", None),
        (
            "POST",
            "/api/v1/messages/message-1/feedback",
            {"rating": "positive"},
        ),
        (
            "POST",
            "/api/v1/feedback",
            {"message_id": "message-1", "rating": "positive"},
        ),
    ]

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=capture), base_url="http://test"
    ) as client:
        responses = []
        for method, path, payload in requests:
            request_options = {"headers": headers}
            if payload is not None:
                request_options["json"] = payload
            responses.append(await client.request(method, path, **request_options))

    assert capture.cookie_headers == [
        [b"tokenAdmin=synthetic-first", b"tokenAdmin=synthetic-second"]
    ] * len(requests)
    assert [response.status_code for response in responses] == [400] * len(requests)
    assert [response.json()["error"]["errorCode"] for response in responses] == [
        "VALIDATION_ERROR"
    ] * len(requests)
    assert tenant_fake.context_calls == []
    assert tenant_fake.course_calls == []
    chat_service.answer_question.assert_not_awaited()
    conversation_service.list_conversations.assert_not_awaited()
    conversation_service.get_conversation.assert_not_awaited()
    conversation_service.delete_conversation.assert_not_awaited()
    feedback_service.submit_feedback.assert_not_awaited()


# --- chat-p04-closure T1: client headers never carry identity authority ---


@pytest.mark.asyncio
async def test_cors_preflight_does_not_allow_client_user_identity_header(tenant_fake):
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        allowed = await client.options(
            f"/api/v1/courses/{COURSE}/chat",
            headers={
                "Origin": ORIGIN,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "x-tenant-id,x-csrf-token",
            },
        )
        forged = await client.options(
            f"/api/v1/courses/{COURSE}/chat",
            headers={
                "Origin": ORIGIN,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "x-user-id",
            },
        )

    assert allowed.status_code == 200
    assert forged.status_code == 400
    assert (
        "x-user-id"
        not in allowed.headers.get("access-control-allow-headers", "").lower()
    )


@pytest.mark.asyncio
async def test_read_routes_bind_verified_user_not_forged_headers(tenant_fake):
    service = AsyncMock()
    service.list_conversations.return_value = {
        "successful": True,
        "data": {"items": [], "next_cursor": None},
        "error": None,
    }
    app.dependency_overrides[get_conversation_service] = lambda: service
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.get(
            "/api/v1/conversations",
            headers={
                **read_headers("verified-session"),
                "X-User-Id": "d" * 24,
                "X-Owner-User-Id": "d" * 24,
            },
        )

    assert response.status_code == 200
    kwargs = service.list_conversations.await_args.kwargs
    assert kwargs["user_id"] == USER
    assert "d" * 24 not in repr(kwargs)
    assert tenant_fake.context_calls == [
        {
            "tenant_id": TENANT,
            "session_cookie": "tokenAdmin=verified-session",
            "csrf_token": None,
        }
    ]
