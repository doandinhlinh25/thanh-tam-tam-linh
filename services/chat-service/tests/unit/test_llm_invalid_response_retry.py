"""One retry when the LLM answers HTTP 200 with an empty or malformed body."""

import logging

import httpx
import pytest

from app.ai.llm.providers.openai_provider import OpenAIProvider
from app.ai.llm.schemas import LLMMessage, LLMRequest
from app.core.config import Settings
from app.services.errors import (
    ProviderAuthError,
    ProviderInvalidResponseError,
    ProviderRateLimitError,
)

SECRET = "nội dung không được ghi log"


def _body(content, finish_reason="stop", usage=(10, 5)):
    body = {
        "model": "test-model",
        "choices": [{"message": {"content": content}, "finish_reason": finish_reason}],
    }
    if usage is not None:
        body["usage"] = {
            "prompt_tokens": usage[0],
            "completion_tokens": usage[1],
            "completion_tokens_details": {"reasoning_tokens": usage[1]},
        }
    return httpx.Response(200, json=body)


GOOD = _body("Trả lời [1].")
EMPTY = _body("", "length", (10, 2048))
ERROR_BODY = httpx.Response(200, json={"error": {"code": 502, "message": SECRET}})


async def _generate(*responses):
    queue, calls = list(responses), []

    def handler(request):
        calls.append(request)
        return queue.pop(0)

    settings = Settings(
        LLM_API_KEY="sk-test", LLM_MODEL="test-model", LLM_MAX_RETRIES=0
    )
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        provider = OpenAIProvider(settings, client=client)
        request = LLMRequest(messages=[LLMMessage(role="user", content=SECRET)])
        try:
            return await provider.generate(request), calls
        except Exception as exc:  # noqa: BLE001 - the test inspects the failure.
            return exc, calls


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "bad",
    [
        EMPTY,
        _body(None),
        ERROR_BODY,
        httpx.Response(200, json={"choices": []}),
        httpx.Response(200, json=[1]),
        httpx.Response(200, content=b"not json"),
    ],
)
async def test_unusable_response_is_retried_once(bad):
    result, calls = await _generate(bad, GOOD)
    assert result.content == "Trả lời [1]."
    assert len(calls) == 2
    assert calls[0].content == calls[1].content


@pytest.mark.asyncio
async def test_good_response_is_not_retried():
    result, calls = await _generate(GOOD)
    assert (result.total_tokens, len(calls)) == (15, 1)


@pytest.mark.asyncio
async def test_second_unusable_response_is_a_technical_error():
    result, calls = await _generate(EMPTY, EMPTY)
    assert isinstance(result, ProviderInvalidResponseError)
    assert len(calls) == 2


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("status", "error"), [(429, ProviderRateLimitError), (401, ProviderAuthError)]
)
async def test_http_errors_are_not_retried_by_this_rule(status, error):
    result, calls = await _generate(httpx.Response(status))
    assert isinstance(result, error)
    assert len(calls) == 1
    result, calls = await _generate(EMPTY, httpx.Response(status))
    assert isinstance(result, error)
    assert len(calls) == 2


@pytest.mark.asyncio
async def test_usage_includes_the_discarded_call():
    result, _ = await _generate(EMPTY, GOOD)
    assert (result.prompt_tokens, result.completion_tokens) == (20, 2053)
    assert result.total_tokens == 2073


@pytest.mark.asyncio
async def test_usage_is_unknown_when_the_discarded_call_did_not_report_it():
    result, _ = await _generate(ERROR_BODY, GOOD)
    assert result.prompt_tokens is None
    assert result.total_tokens is None


@pytest.mark.asyncio
async def test_log_explains_the_failure_without_any_content(caplog):
    with caplog.at_level(logging.WARNING, logger="chat-service"):
        logging.getLogger("chat-service").addHandler(caplog.handler)
        try:
            await _generate(EMPTY, ERROR_BODY)
        finally:
            logging.getLogger("chat-service").removeHandler(caplog.handler)
    assert "'finish_reason': 'length'" in caplog.text
    assert "'completion_tokens': '2048'" in caplog.text
    assert "'error_code': '502'" in caplog.text
    assert SECRET not in caplog.text
    assert "sk-test" not in caplog.text
