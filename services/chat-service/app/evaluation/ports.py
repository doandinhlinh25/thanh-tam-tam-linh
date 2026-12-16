"""I/O boundaries for the evaluation runner.

The runner executes the real ``AIPipeline``; only the network edges are
replaced: Auth delegation, Retrieval (synthetic, deterministic) and the LLM
(scripted for ``offline`` mode, a throttled real provider for ``llm`` mode).
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import time
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from typing import Any, Protocol

from app.ai.llm.schemas import LLMRequest, LLMResponse
from app.ai.retrieval.result import RetrievalBatch
from app.domain.value_objects.evidence import Evidence
from app.evaluation.dataset import EvalCase, EvalChunk
from app.integrations.auth_actor_delegation.context import OpaqueActorDelegation
from app.integrations.retrieval_service.exceptions import (
    RetrievalAccessDeniedException,
    RetrievalServiceUnavailableException,
    RetrievalTimeoutException,
)
from app.services.errors import (
    ProviderAuthError,
    ProviderRateLimitError,
    ProviderTimeoutError,
    ProviderUnavailableError,
)

ORDER_GENERATOR_VERSION = "synthetic-order-v1"
EVIDENCE_PREFIX = "ev-"

LLM_ERROR_FACTORIES: dict[str, Callable[[], Exception]] = {
    "LLM_UPSTREAM_TIMEOUT": ProviderTimeoutError,
    "LLM_PROVIDER_RATE_LIMITED": ProviderRateLimitError,
    "LLM_PROVIDER_UNAVAILABLE": ProviderUnavailableError,
    "LLM_PROVIDER_AUTH_FAILED": ProviderAuthError,
}


class VariantUnavailable(RuntimeError):
    """A variant needs a component (reranker) that has not been provided."""

    error_code = "VARIANT_UNAVAILABLE"


class BudgetExceeded(RuntimeError):
    """The request or token budget of an ``llm`` run is exhausted."""


class RerankerPort(Protocol):
    """Reorders already-authorized candidates (variants B and C only)."""

    version: str

    async def rerank(self, question: str, chunks: list[EvalChunk]) -> list[str]:
        """Return the corpus ids of ``chunks`` in the new order (a permutation)."""
        ...


# --------------------------------------------------------------------------
# Auth delegation
# --------------------------------------------------------------------------
class FakeAuthDelegationClient:
    """Issues a short-lived opaque reference and records revocation."""

    def __init__(self) -> None:
        self.issued = 0
        self.revoked = 0

    async def issue(self, _context: Any) -> tuple[OpaqueActorDelegation, datetime]:
        self.issued += 1
        return OpaqueActorDelegation("synthetic-eval-reference"), datetime.now(
            UTC
        ) + timedelta(seconds=60)

    async def revoke(self, _reference: OpaqueActorDelegation) -> None:
        self.revoked += 1


# --------------------------------------------------------------------------
# Retrieval
# --------------------------------------------------------------------------
def seeded_order(case_id: str, corpus_ids: list[str], seed: int) -> list[str]:
    """Deterministic order independent of K, run id, wall clock and ``hash()``."""

    def key(corpus_id: str) -> tuple[str, str]:
        payload = json.dumps(
            {
                "case_id": case_id,
                "corpus_id": corpus_id,
                "generator_version": ORDER_GENERATOR_VERSION,
                "seed": seed,
            },
            sort_keys=True,
            separators=(",", ":"),
            ensure_ascii=False,
        )
        return hashlib.sha256(payload.encode("utf-8")).hexdigest(), corpus_id

    return sorted(corpus_ids, key=key)


class SyntheticRetrievalClient:
    """Drop-in for ``RetrievalClient``: serves the case's authorized pool.

    Records per-call latency so the runner can report the retrieval stage.
    """

    def __init__(
        self,
        case: EvalCase,
        *,
        seed: int,
        reranker: RerankerPort | None = None,
        reranker_name: str | None = None,
    ) -> None:
        self.case = case
        self.seed = seed
        self.reranker = reranker
        self.reranker_name = reranker_name
        self.calls = 0
        self.elapsed_ms = 0.0
        self.ordered_ids: list[str] = []

    async def retrieve(self, request: Any, _reference: Any) -> RetrievalBatch:
        started = time.perf_counter()
        self.calls += 1
        try:
            failure = self.case.retrieval_failure
            if failure == "unavailable":
                raise RetrievalServiceUnavailableException(
                    "Retrieval service unavailable"
                )
            if failure == "timeout":
                raise RetrievalTimeoutException("Retrieval service timeout")
            if failure == "denied":
                raise RetrievalAccessDeniedException("Retrieval access denied")

            by_id = {chunk.corpus_id: chunk for chunk in self.case.pool}
            order = seeded_order(self.case.case_id, list(by_id), self.seed)
            reranker_version: str | None = None
            if self.reranker_name is not None:
                if self.reranker is None:
                    raise VariantUnavailable("reranker unavailable")
                order = await self.reranker.rerank(
                    self.case.question, [by_id[i] for i in order]
                )
                if sorted(order) != sorted(by_id):
                    raise VariantUnavailable("reranker returned a non-permutation")
                reranker_version = self.reranker.version
            final_k = int(getattr(request, "final_k", 8))
            order = order[:final_k]
            self.ordered_ids = list(order)
            candidates = tuple(
                Evidence(
                    evidence_id=f"{EVIDENCE_PREFIX}{corpus_id}",
                    chunk_id=by_id[corpus_id].chunk_id,
                    document_id=by_id[corpus_id].document_id,
                    document_name=by_id[corpus_id].document_name,
                    document_version=by_id[corpus_id].document_version,
                    page_from=by_id[corpus_id].page_from,
                    page_to=by_id[corpus_id].page_to,
                    text=by_id[corpus_id].text,
                    # Synthetic, monotonic and meaningless as a relevance scale.
                    retrieval_score=round(1.0 - 0.05 * rank, 4),
                    rank=rank + 1,
                    source_type="official",
                )
                for rank, corpus_id in enumerate(order)
            )
            return RetrievalBatch(
                request_id=str(getattr(request, "request_id", "")),
                pipeline_variant="A",
                retriever_version="synthetic-dense-a-v1",
                index_version="synthetic-index-v1",
                embedding_model_version=reranker_version or "synthetic-embedding-v1",
                candidates=candidates,
            )
        finally:
            self.elapsed_ms += (time.perf_counter() - started) * 1000


# --------------------------------------------------------------------------
# LLM
# --------------------------------------------------------------------------
def _first_sentence(text: str, limit: int = 240) -> str:
    cleaned = " ".join(text.split())
    end = cleaned.find(". ")
    sentence = cleaned if end == -1 else cleaned[: end + 1]
    return sentence[:limit].rstrip()


class ScriptedLLM:
    """Deterministic stand-in for the model; behaviour comes from the case.

    It proves pipeline mechanics only. It is not a language model, so results
    obtained with it say nothing about answer quality.
    """

    def __init__(self, case: EvalCase, ordered_ids: Callable[[], list[str]]) -> None:
        self.case = case
        self._ordered_ids = ordered_ids
        self.calls = 0
        self.elapsed_ms = 0.0
        self.last_content: str | None = None

    async def generate(self, _request: LLMRequest) -> LLMResponse:
        started = time.perf_counter()
        self.calls += 1
        self.last_content = None
        try:
            response = await self._scripted_response()
            self.last_content = response.content
            return response
        finally:
            self.elapsed_ms += (time.perf_counter() - started) * 1000

    async def _scripted_response(self) -> LLMResponse:
        script = self.case.script
        if script.mode == "raise":
            factory = LLM_ERROR_FACTORIES.get(script.error or "")
            if factory is None:
                raise ValueError(f"unknown scripted error {script.error!r}")
            raise factory()
        if script.mode == "cite_index":
            return self._response(f"Câu trả lời dựa trên tài liệu [{script.index}].")
        if script.mode == "refuse_plain":
            return self._response("Xin lỗi, tài liệu không chứa thông tin này.")
        order = self._ordered_ids()
        by_id = {chunk.corpus_id: chunk for chunk in self.case.pool}
        if script.mode == "cite_supporting":
            for position, corpus_id in enumerate(order, 1):
                if corpus_id in self.case.supporting_ids:
                    text = _first_sentence(by_id[corpus_id].text)
                    return self._response(f"Theo tài liệu: {text} [{position}]")
        return self._response("Không đủ thông tin để trả lời [1].")

    @staticmethod
    def _response(content: str) -> LLMResponse:
        return LLMResponse(
            content=content,
            model="scripted-llm",
            prompt_tokens=0,
            completion_tokens=0,
            total_tokens=0,
        )


class ThrottledLLM:
    """Wraps a real provider with a rate limit, a hard budget and a 429 policy.

    * Calls are spaced at least ``60 / requests_per_minute`` seconds apart.
    * ``BudgetExceeded`` is raised *before* a call once the request budget or
      the token budget is already spent (so a call may overshoot the token
      budget by at most one response).
    * ``ProviderRateLimitError`` is retried up to ``rate_limit_retries`` times
      after ``rate_limit_wait_seconds``; every retry is counted and reported.
    """

    def __init__(
        self,
        provider: Any,
        *,
        requests_per_minute: int,
        max_requests: int,
        max_total_tokens: int,
        rate_limit_retries: int,
        rate_limit_wait_seconds: float,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.provider = provider
        self.min_interval = 60.0 / requests_per_minute
        self.max_requests = max_requests
        self.max_total_tokens = max_total_tokens
        self.rate_limit_retries = rate_limit_retries
        self.rate_limit_wait_seconds = rate_limit_wait_seconds
        self._sleep = sleep
        self._clock = clock
        self._last_call: float | None = None
        self.requests = 0
        self.total_tokens = 0
        self.rate_limit_retries_used = 0
        self.rate_limited_calls = 0
        self.elapsed_ms = 0.0
        self.calls = 0
        self.last_content: str | None = None

    async def _pace(self) -> None:
        if self._last_call is not None:
            wait = self.min_interval - (self._clock() - self._last_call)
            if wait > 0:
                await self._sleep(wait)
        self._last_call = self._clock()

    async def generate(self, request: LLMRequest) -> Any:
        attempts = 0
        while True:
            if self.requests >= self.max_requests:
                raise BudgetExceeded("request budget exhausted")
            if self.total_tokens >= self.max_total_tokens:
                raise BudgetExceeded("token budget exhausted")
            await self._pace()
            self.requests += 1
            self.calls += 1
            self.last_content = None
            started = time.perf_counter()
            try:
                response = await self.provider.generate(request)
            except ProviderRateLimitError:
                self.rate_limited_calls += 1
                if attempts >= self.rate_limit_retries:
                    raise
                attempts += 1
                self.rate_limit_retries_used += 1
                await self._sleep(self.rate_limit_wait_seconds)
                continue
            finally:
                self.elapsed_ms += (time.perf_counter() - started) * 1000
            self.total_tokens += int(getattr(response, "total_tokens", 0) or 0)
            self.last_content = str(getattr(response, "content", "") or "")
            return response
