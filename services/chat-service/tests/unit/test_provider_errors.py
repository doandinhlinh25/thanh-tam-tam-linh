import pytest
from fastapi import Request

from app.api.controllers.llm_controller import get_provider
from app.main import app
from app.services.errors import (
    LLMUnavailableError,
    LLMUpstreamBadGatewayError,
    ProviderAuthError,
    ProviderBadGatewayError,
    ProviderInvalidResponseError,
    ProviderRateLimitError,
    ProviderTimeoutError,
    ProviderUnavailableError,
)

try:
    from conftest import FakeProvider
except ImportError:
    from tests.conftest import FakeProvider


@pytest.mark.parametrize(
    "error, status, code",
    [
        (ProviderTimeoutError, 504, "LLM_UPSTREAM_TIMEOUT"),
        (ProviderRateLimitError, 503, "LLM_PROVIDER_RATE_LIMITED"),
        (ProviderAuthError, 502, "LLM_PROVIDER_AUTH_FAILED"),
        (ProviderUnavailableError, 502, "LLM_PROVIDER_UNAVAILABLE"),
        (ProviderInvalidResponseError, 502, "LLM_INVALID_RESPONSE"),
        (ProviderBadGatewayError, 502, "LLM_UPSTREAM_BAD_GATEWAY"),
        (LLMUpstreamBadGatewayError, 502, "LLM_UPSTREAM_BAD_GATEWAY"),
        (LLMUnavailableError, 502, "LLM_UNAVAILABLE"),
    ],
)
@pytest.mark.asyncio
async def test_provider_error_mapping(client, error, status, code):
    app.dependency_overrides[get_provider] = lambda: FakeProvider(error=error())
    response = await client.post(
        "/internal/llm/generate",
        json={
            "messages": [{"role": "user", "content": "hello"}],
            "max_output_tokens": 8,
            "temperature": 0,
            "output_format": "text",
        },
        headers={"Authorization": "Bearer test-access-token"},
    )
    assert response.status_code == status
    assert response.json()["error"]["code"] == code
    assert "test-access-token" not in response.text


def _error_request(path="/courses/c1/chat", headers=None, state=None):
    return Request(
        {
            "type": "http",
            "asgi": {"version": "3.0"},
            "http_version": "1.1",
            "method": "GET",
            "scheme": "http",
            "path": path,
            "raw_path": path.encode(),
            "query_string": b"",
            "headers": headers or [],
            "client": ("test", 1),
            "server": ("test", 80),
            "state": state or {},
        }
    )


def test_request_id_uses_valid_state_then_header_and_generates_fallback():
    from app.api.error_handlers import _request_id

    state_id = "12345678-1234-5678-1234-567812345678"
    assert _request_id(_error_request(state={"request_id": state_id})) == state_id
    assert (
        _request_id(
            _error_request(
                headers=[(b"x-request-id", state_id.encode())],
                state={"request_id": "invalid-state-id"},
            )
        )
        == state_id
    )
    generated = _request_id(
        _error_request(headers=[(b"x-request-id", b"invalid-header-id")])
    )
    assert len(generated) == 36


@pytest.mark.asyncio
async def test_unhandled_internal_llm_error_is_sanitized():
    handler = app.exception_handlers[Exception]
    response = await handler(
        _error_request("/internal/llm/generate"),
        RuntimeError("secret provider response"),
    )
    assert response.status_code == 500
    assert b"LLM_INTERNAL_ERROR" in response.body
    assert b"secret provider response" not in response.body
