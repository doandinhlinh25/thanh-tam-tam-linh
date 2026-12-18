"""Regression tests for High/Medium hardening fixes in chat-service."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from starlette.requests import Request

from app.ai.llm.providers.openai_provider import OpenAIProvider
from app.ai.llm.schemas import LLMResponse
from app.ai.pipeline import AIPipeline
from app.ai.retrieval.result import RetrievalBatch
from app.api.controllers.chat_controller import _resolve_request_id
from app.core.config import Settings
from app.domain.value_objects.evidence import Evidence
from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.auth_actor_delegation.client import AuthActorDelegationClient
from app.integrations.auth_actor_delegation.context import (
    DelegationIssueContext,
    OpaqueActorDelegation,
)
from app.main import app, create_app
from app.schemas.llm import GenerateRequest, Message


def _make_request(path: str) -> Request:
    return Request(
        {
            "type": "http",
            "method": "POST",
            "path": path,
            "headers": [],
            "query_string": b"",
            "scheme": "http",
            "server": ("testserver", 80),
        }
    )


@pytest.mark.asyncio
async def test_auth_delegation_client_uses_concurrent_connection_pool():
    client = AuthActorDelegationClient(
        base_url="http://auth",
        service_token="a" * 32,
    )
    http = await client._get_client()
    try:
        assert http._transport._pool._max_connections == 20
        assert http._transport._pool._max_keepalive_connections == 10
    finally:
        await client.close()


def test_docs_disabled_in_production_enabled_in_development():
    prod_app = create_app(Settings(APP_ENV="production"))
    assert prod_app.docs_url is None
    assert prod_app.redoc_url is None
    assert prod_app.openapi_url is None

    dev_app = create_app(Settings(APP_ENV="development"))
    assert dev_app.docs_url == "/docs"
    assert dev_app.redoc_url == "/redoc"
    assert dev_app.openapi_url == "/openapi.json"


def test_resolve_request_id_sanitizes_untrusted_header():
    uuid_fallback = "12345678-1234-5678-1234-567812345678"
    assert (
        _resolve_request_id("req-envelope-test", uuid_fallback) == "req-envelope-test"
    )
    assert _resolve_request_id("bad\r\nid", uuid_fallback) == uuid_fallback
    assert _resolve_request_id("has spaces", uuid_fallback) == uuid_fallback
    assert _resolve_request_id("x" * 200, uuid_fallback) == uuid_fallback
    assert _resolve_request_id(None, uuid_fallback) == uuid_fallback


@pytest.mark.asyncio
async def test_unhandled_api_exception_returns_standard_envelope_and_logs():
    handler = app.exception_handlers[Exception]
    with patch("app.api.error_handlers.logger.exception") as mock_log:
        response = await handler(
            _make_request("/api/v1/courses/507f1f77bcf86cd799439011/chat"),
            RuntimeError("sensitive db traceback"),
        )
    assert response.status_code == 500
    body = json.loads(response.body)
    assert body["successful"] is False
    assert body["success"] is False
    assert body["data"] is None
    assert body["error"]["errorCode"] == "INTERNAL_SERVER_ERROR"
    assert "sensitive db traceback" not in response.body.decode()
    mock_log.assert_called_once()


@pytest.mark.asyncio
async def test_semantic_refusal_records_llm_tokens_and_model():
    candidate = Evidence(
        evidence_id="ev-1",
        chunk_id="chunk-1",
        document_id="doc-1",
        document_version=1,
        document_name="Syllabus",
        page_from=1,
        page_to=1,
        text="Course overview text.",
        retrieval_score=0.9,
        rank=1,
    )
    batch = RetrievalBatch(
        request_id="req-1",
        pipeline_variant="A",
        retriever_version="dense-a-v1",
        index_version="idx-1",
        embedding_model_version="emb-1",
        candidates=(candidate,),
    )
    retrieval_client = MagicMock()
    retrieval_client.retrieve = AsyncMock(return_value=batch)

    auth_client = MagicMock()
    auth_client.issue = AsyncMock(
        return_value=(
            OpaqueActorDelegation("ad1_" + "a" * 43),
            datetime.now(UTC) + timedelta(minutes=5),
        )
    )
    auth_client.revoke = AsyncMock(return_value=None)

    llm_provider = MagicMock()
    llm_provider.generate = AsyncMock(
        return_value=LLMResponse(
            content="Tài liệu học phần không đề cập thông tin này [1].",
            model="gemini-2.5-flash",
            prompt_tokens=120,
            completion_tokens=18,
            total_tokens=138,
            finish_reason="stop",
        )
    )

    pipeline = AIPipeline(
        retrieval_client=retrieval_client,
        llm_provider=llm_provider,
        auth_delegation_client=auth_client,
    )
    ctx = TenantContext(
        tenant_id="507f1f77bcf86cd799439011",
        user_id="507f1f77bcf86cd799439012",
        course_id="507f1f77bcf86cd799439013",
        request_id="req-1",
    )
    delegation = DelegationIssueContext(
        tenant_id=ctx.tenant_id,
        course_id=ctx.course_id or "",
        actor_user_id=ctx.user_id,
        request_id="req-1",
        session_cookie="tokenAdmin=abc",
        csrf_token="csrf-1",
    )

    result = await pipeline.run(
        "Hỏi ngoài phạm vi?", ctx, delegation_context=delegation
    )

    assert result.result_state == "insufficient_evidence"
    assert result.metadata["reason"] == "semantic_refusal"
    assert result.metadata["llm_called"] is True
    assert result.metadata["llm_model"] == "gemini-2.5-flash"
    assert result.metadata["prompt_tokens"] == 120
    assert result.metadata["completion_tokens"] == 18
    assert result.metadata["total_tokens"] == 138


@pytest.mark.asyncio
async def test_openai_provider_reuses_client_and_sleeps_on_retry():
    cfg = Settings(
        LLM_BASE_URL="https://api.openai.test/v1",
        LLM_MODEL="test-model",
        LLM_API_KEY="test-key",
        LLM_MAX_RETRIES=1,
    )
    provider = OpenAIProvider(cfg)
    ok_resp = httpx.Response(
        status_code=200,
        json={
            "model": "test-model",
            "choices": [
                {
                    "message": {"role": "assistant", "content": "OK"},
                    "finish_reason": "stop",
                }
            ],
            "usage": None,
        },
        request=httpx.Request("POST", "https://api.openai.test/v1/chat/completions"),
    )
    req = GenerateRequest(
        messages=[Message(role="user", content="Hello")],
        max_output_tokens=32,
        temperature=0.0,
    )

    try:
        with (
            patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post,
            patch(
                "app.ai.llm.providers.openai_provider.asyncio.sleep",
                new_callable=AsyncMock,
            ) as mock_sleep,
        ):
            mock_post.side_effect = [
                httpx.TimeoutException("timeout"),
                ok_resp,
                ok_resp,
            ]
            res1 = await provider.generate(req)
            first_client = provider._client
            res2 = await provider.generate(req)
            second_client = provider._client

        assert res1.text == "OK"
        assert res2.text == "OK"
        assert first_client is not None
        assert first_client is second_client
        mock_sleep.assert_awaited_once_with(0.25)
    finally:
        await provider.aclose()
        assert provider._client is not None and provider._client.is_closed


@pytest.mark.asyncio
async def test_feedback_service_rolls_back_on_validation_or_not_found():
    from app.core.exceptions import NotFoundException
    from app.services.feedback_service import FeedbackService

    uow = MagicMock()
    uow.begin = AsyncMock()
    uow.commit = AsyncMock()
    uow.rollback = AsyncMock()

    message_repo = MagicMock()
    message_repo.get_by_id = AsyncMock(return_value=None)
    feedback_repo = MagicMock()

    service = FeedbackService(
        feedback_repo=feedback_repo, message_repo=message_repo, uow=uow
    )
    with pytest.raises(NotFoundException):
        await service.submit_feedback(
            message_id="msg-missing",
            user_id="user-1",
            tenant_id="tenant-1",
            rating="positive",
        )
    uow.begin.assert_awaited_once()
    uow.rollback.assert_awaited_once()
    uow.commit.assert_not_awaited()


@pytest.mark.asyncio
async def test_request_body_limit_middleware_rejects_oversized_payload():
    limited_app = create_app(Settings(MAX_REQUEST_BODY_BYTES=64))
    transport = httpx.ASGITransport(app=limited_app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.post(
            "/api/v1/courses/507f1f77bcf86cd799439011/chat",
            content=b"{" + b"a" * 200 + b"}",
            headers={"Content-Type": "application/json"},
        )
    assert res.status_code == 413
    body = res.json()
    assert body["successful"] is False
    assert body["error"]["errorCode"] == "REQUEST_BODY_TOO_LARGE"


def test_settings_masks_secrets_and_matches_retrieval_port():
    cfg = Settings(
        _env_file=None,
        LLM_API_KEY="super-secret-llm-key",
        LLM_API_ACCESS_TOKEN="super-secret-internal-token",
        OPENAI_API_KEY="super-secret-openai-key",
        AUTH_SECRET_KEY="super-secret-auth-key",
    )
    rendered = repr(cfg)
    assert "super-secret-llm-key" not in rendered
    assert "super-secret-internal-token" not in rendered
    assert "super-secret-openai-key" not in rendered
    assert "super-secret-auth-key" not in rendered
    assert cfg.RETRIEVAL_SERVICE_URL == "http://localhost:8002"


def test_partial_answer_with_refusal_disclaimer_is_not_discarded():
    from app.ai.answer_parser import parse_answer
    from app.ai.answer_validator import AnswerValidator

    validator = AnswerValidator()

    hc05_answer = (
        "Dựa trên tài liệu được cung cấp, constructor injection làm cho các cộng tác viên "
        "bắt buộc (required collaborators) hiển thị rõ trong constructor của một kiểu dữ liệu [1]. "
        "Tài liệu không đề cập đến hiệu năng runtime [1]."
    )
    hc05_context = (
        "[1] Source: Synthetic Architecture Notes (Page 2)\n"
        "Content: Constructor injection makes required collaborators visible in a type's constructor. "
        "The document does not discuss runtime performance."
    )
    parsed_hc05 = parse_answer(hc05_answer, 1)
    assert parsed_hc05.semantic_refusal is False
    assert parsed_hc05.citation_indices == (1,)
    assert validator.validate(parsed_hc05.text, hc05_context) is True

    q002_answer = (
        "Việc cung cấp phụ thuộc từ bên ngoài giúp tường minh hóa các phụ thuộc và cho phép "
        "người gọi cung cấp các đối tượng giả (test doubles) để kiểm thử [2]. "
        "*(Lưu ý: Các tài liệu được cung cấp không đề cập chi tiết cụ thể về tác động riêng biệt "
        'đến "coupling" trong trường hợp này [2]).*'
    )
    q002_context = (
        "[2] Source: Dependency Guide (Page 1)\n"
        "Content: Supplying dependencies externally makes them explicit and lets callers supply test doubles."
    )
    parsed_q002 = parse_answer(q002_answer, 2)
    assert parsed_q002.semantic_refusal is False
    assert parsed_q002.citation_indices == (2,)
    assert validator.validate(parsed_q002.text, q002_context) is True

    # Full refusals (single sentence or apology-led) remain semantic_refusal=True
    assert parse_answer("Không đủ thông tin [1].", 1).semantic_refusal is True
    assert (
        parse_answer(
            "Xin lỗi, tài liệu không chứa thông tin về câu hỏi này. Phần này không có trong nguồn [1].",
            1,
        ).semantic_refusal
        is True
    )


def test_cross_lingual_vietnamese_answer_against_english_chunk_validates():
    from app.ai.answer_validator import AnswerValidator

    validator = AnswerValidator()
    en_context = (
        "[1] Source: Guide (Page 3)\n"
        "Content: Accumulated debt can increase maintenance cost because engineers need more context, "
        "work around brittle assumptions, and spend longer validating changes."
    )
    faithful_vi = (
        "Nợ tích lũy có thể khiến việc bảo trì và xác minh thay đổi tốn nhiều thời gian hơn "
        "vì các kỹ sư cần nhiều bối cảnh hơn và phải xử lý các giả định dễ vỡ [1]."
    )
    assert validator.validate(faithful_vi, en_context) is True

    disjoint_vi = (
        "Hôm nay thời tiết rất đẹp và xe buýt chạy rất nhanh trên cao tốc [1]."
    )
    assert validator.validate(disjoint_vi, en_context) is False
