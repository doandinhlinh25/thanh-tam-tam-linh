from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from starlette.requests import Request

from app.api.controllers.chat_controller import ask_course_chat
from app.core.exceptions import ValidationException
from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.auth_actor_delegation.context import DelegationIssueContext
from app.schemas.chat.request import CourseChatRequest


def _request(*idempotency_keys: str) -> Request:
    return Request(
        {
            "type": "http",
            "headers": [
                (b"idempotency-key", key.encode()) for key in idempotency_keys
            ],
        }
    )


def _delegation_context() -> DelegationIssueContext:
    return DelegationIssueContext(
        tenant_id="tenant-1",
        course_id="course-1",
        actor_user_id="user-1",
        request_id="request-1",
        session_cookie="tokenAdmin=synthetic",
        csrf_token="csrf-synthetic",
    )


def _chat_result() -> SimpleNamespace:
    return SimpleNamespace(
        citations=[],
        status="answered",
        answer="answer",
        metadata={},
        data=None,
        conversation_id="conversation-1",
        message_id="message-1",
    )


@pytest.mark.asyncio
async def test_valid_idempotency_header_is_forwarded_without_replacing_request_id():
    key = str(uuid4())
    chat_service = AsyncMock()
    chat_service.answer_question.return_value = _chat_result()

    await ask_course_chat(
        course_id="course-1",
        payload=CourseChatRequest(question="Question?"),
        request=_request(key),
        x_request_id="correlation-1",
        idempotency_key=None,
        context=TenantContext("tenant-1", "user-1", "course-1"),
        delegation_context=_delegation_context(),
        chat_service=chat_service,
    )

    kwargs = chat_service.answer_question.await_args.kwargs
    assert kwargs["idempotency_key"] == key
    assert kwargs["context"].request_id == "correlation-1"


@pytest.mark.asyncio
async def test_duplicate_idempotency_headers_are_rejected_before_service_call():
    chat_service = AsyncMock()

    with pytest.raises(ValidationException):
        await ask_course_chat(
            course_id="course-1",
            payload=CourseChatRequest(question="Question?"),
            request=_request(str(uuid4()), str(uuid4())),
            x_request_id="correlation-1",
            idempotency_key=None,
            context=TenantContext("tenant-1", "user-1", "course-1"),
            delegation_context=_delegation_context(),
            chat_service=chat_service,
        )

    chat_service.answer_question.assert_not_awaited()


@pytest.mark.asyncio
async def test_non_uuidv4_idempotency_header_is_rejected_before_service_call():
    chat_service = AsyncMock()

    with pytest.raises(ValidationException):
        await ask_course_chat(
            course_id="course-1",
            payload=CourseChatRequest(question="Question?"),
            request=_request("00000000-0000-0000-0000-000000000000"),
            x_request_id="correlation-1",
            idempotency_key=None,
            context=TenantContext("tenant-1", "user-1", "course-1"),
            delegation_context=_delegation_context(),
            chat_service=chat_service,
        )

    chat_service.answer_question.assert_not_awaited()
