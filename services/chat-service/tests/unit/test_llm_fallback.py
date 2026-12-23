"""Live chat switches to the backup model; evaluation never does."""

import asyncio
import json
import time
from types import SimpleNamespace

import httpx
import pytest
from pydantic import ValidationError

from app.ai.llm import fallback as fallback_module
from app.ai.llm.factory import LLMFactory
from app.ai.llm.fallback import FallbackProvider
from app.ai.llm.providers.openai_provider import OpenAIProvider
from app.ai.llm.schemas import LLMMessage, LLMRequest, LLMResponse
from app.ai.pipeline import _combined_usage
from app.core.config import Settings
from app.services.errors import (
    LLMUnavailableError,
    ProviderAuthError,
    ProviderInvalidResponseError,
    ProviderRateLimitError,
    ProviderTimeoutError,
)
from app.services.evaluation_runtime import LiveEvaluationRuntime
from tests.unit.test_follow_up import CITED, STANDALONE, _run

REQUEST = LLMRequest(messages=[LLMMessage(role="user", content="Hỏi")])
SLOW = object()


class _Model:
    """Plays its steps in order, then repeats the last one."""

    def __init__(self, name, *steps):
        self.name = name
        self.steps = list(steps)
        self.calls = 0
        self.closed = False

    async def generate(self, _request):
        step = self.steps[min(self.calls, len(self.steps) - 1)]
        self.calls += 1
        if step is SLOW:
            await asyncio.sleep(30)
        if isinstance(step, BaseException):
            raise step
        return LLMResponse(
            content=step,
            model=self.name,
            prompt_tokens=10,
            completion_tokens=5,
            total_tokens=15,
        )

    async def aclose(self):
        self.closed = True


def _chat(main, backup, seconds=5.0):
    return FallbackProvider(main, backup, primary_seconds=seconds)


def _settings(**overrides):
    values = {
        "LLM_BASE_URL": "https://main.test/v1",
        "LLM_MODEL": "main-model",
        "LLM_API_KEY": "main-key",
        "LLM_FALLBACK_BASE_URL": "https://backup.test/v1",
        "LLM_FALLBACK_MODEL": "backup-model",
        "LLM_FALLBACK_API_KEY": "backup-key",
        **overrides,
    }
    return Settings(_env_file=None, **values)


async def test_healthy_main_model_never_touches_the_backup():
    main, backup = _Model("main", "ok"), _Model("backup", "ok")
    provider = _chat(main, backup)
    for _ in range(3):
        assert (await provider.generate(REQUEST)).model == "main"
    assert backup.calls == 0


@pytest.mark.parametrize(
    "error",
    [
        LLMUnavailableError(),
        ProviderRateLimitError(),
        ProviderTimeoutError(),
        ProviderInvalidResponseError(),
        ProviderAuthError(),
    ],
)
async def test_provider_error_is_answered_by_the_backup(error):
    provider = _chat(_Model("main", error), _Model("backup", "ok"))
    assert (await provider.generate(REQUEST)).model == "backup"


async def test_slow_main_model_is_cut_off_and_then_skipped():
    main, backup = _Model("main", SLOW), _Model("backup", "ok")
    provider = _chat(main, backup, seconds=0.05)
    started = time.monotonic()
    assert (await provider.generate(REQUEST)).model == "backup"
    assert (await provider.generate(REQUEST)).model == "backup"
    assert time.monotonic() - started < 5
    assert main.calls == 1


async def test_main_model_is_used_again_after_the_cooldown(monkeypatch):
    main = _Model("main", LLMUnavailableError(), "ok")
    provider = _chat(main, _Model("backup", "ok"))
    now = 1000.0
    monkeypatch.setattr(fallback_module, "time", SimpleNamespace(monotonic=lambda: now))
    assert (await provider.generate(REQUEST)).model == "backup"
    now += fallback_module.COOLDOWN_SECONDS - 1
    assert (await provider.generate(REQUEST)).model == "backup"
    now += 2
    assert (await provider.generate(REQUEST)).model == "main"


async def test_cooldown_still_tries_the_main_model_when_the_backup_fails():
    main = _Model("main", LLMUnavailableError(), "ok")
    backup = _Model("backup", "ok", ProviderRateLimitError(), "ok")
    provider = _chat(main, backup)
    assert (await provider.generate(REQUEST)).model == "backup"
    assert (await provider.generate(REQUEST)).model == "main"
    # The main model works again, so the cooldown is over.
    assert (await provider.generate(REQUEST)).model == "main"
    assert backup.calls == 2


async def test_both_failing_reports_the_main_error():
    provider = _chat(
        _Model("main", LLMUnavailableError()),
        _Model("backup", ProviderRateLimitError()),
    )
    with pytest.raises(LLMUnavailableError):
        await provider.generate(REQUEST)


async def test_caller_cancellation_does_not_start_the_backup():
    backup = _Model("backup", "ok")
    provider = _chat(_Model("main", SLOW), backup)
    with pytest.raises(TimeoutError):
        async with asyncio.timeout(0.05):
            await provider.generate(REQUEST)
    assert backup.calls == 0


async def test_close_closes_both():
    main, backup = _Model("main", "ok"), _Model("backup", "ok")
    await _chat(main, backup).aclose()
    assert main.closed and backup.closed


async def test_configured_backup_gets_its_own_endpoint_key_and_model():
    provider = LLMFactory.get_chat_provider(_settings())
    seen = []

    def upstream(request):
        seen.append(
            (
                request.url.host,
                request.headers["authorization"],
                json.loads(request.content)["model"],
            )
        )
        if request.url.host == "main.test":
            return httpx.Response(503, json={"error": {"retry_after": 20}})
        return httpx.Response(
            200,
            json={
                "model": "backup-model",
                "choices": [{"message": {"content": "ok"}, "finish_reason": "stop"}],
            },
        )

    for side in (provider.primary, provider.backup):
        side._client = httpx.AsyncClient(transport=httpx.MockTransport(upstream))
    response = await provider.generate(REQUEST)
    await provider.aclose()
    assert response.model == "backup-model"
    assert seen == [
        ("main.test", "Bearer main-key", "main-model"),
        ("backup.test", "Bearer backup-key", "backup-model"),
    ]


def test_backup_is_off_by_default_and_for_the_evaluation_cli():
    off = _settings(
        LLM_FALLBACK_MODEL="", LLM_FALLBACK_BASE_URL="", LLM_FALLBACK_API_KEY=""
    )
    assert isinstance(LLMFactory.get_chat_provider(off), OpenAIProvider)
    assert isinstance(LLMFactory.get_provider(_settings()), OpenAIProvider)


@pytest.mark.parametrize("missing", ["LLM_FALLBACK_BASE_URL", "LLM_FALLBACK_API_KEY"])
def test_half_configured_backup_fails_at_startup_without_printing_keys(missing):
    with pytest.raises(ValidationError, match="LLM_FALLBACK_MODEL requires") as error:
        _settings(**{missing: ""})
    assert "main-key" not in str(error.value)


async def test_live_evaluation_uses_only_the_main_model(monkeypatch):
    used = []

    class Pipeline:
        def __init__(self, **kwargs):
            used.append(kwargs["llm_provider"])

        async def run(self, *_args, **_kwargs):
            raise LLMUnavailableError()

        async def close(self):
            return None

    monkeypatch.setattr("app.services.evaluation_runtime.AIPipeline", Pipeline)
    main = _Model("main", "ok")
    state = SimpleNamespace(
        retrieval_client=object(),
        llm_provider=_chat(main, _Model("backup", "ok")),
        auth_actor_delegation_client=object(),
    )
    with pytest.raises(LLMUnavailableError):
        await LiveEvaluationRuntime(state).run({"question": "Q"}, None, None)
    assert used == [main]


async def test_usage_names_the_model_that_answered_a_follow_up():
    # The main model rewrites the question, then is overloaded for the answer.
    main = _Model("main", STANDALONE, LLMUnavailableError())
    provider = _chat(main, _Model("backup", CITED))
    result, _retrieval, usage = await _run("giải thích kỹ hơn đi", provider)
    assert result.result_state == "answered"
    assert result.metadata["llm_model"] == "backup"
    assert usage[-1]["model"] == "backup"
    assert usage[-1]["mixed_models"] is True
    assert usage[-1]["total_tokens"] == 30


def test_one_model_is_not_mixed():
    same = [SimpleNamespace(model="main"), SimpleNamespace(model="main")]
    assert _combined_usage(same)["mixed_models"] is False
