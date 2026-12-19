"""Baseline reranker (Variant B) over already-authorized candidates.

The reranker only reorders the passages it is given. It never fetches, adds or
removes candidates, and it rejects any scorer output that is not exactly one
finite score per input passage. See docs/architecture/adr/0002-reranker-variant-b.md.
"""

from __future__ import annotations

import asyncio
import json
import math
import time
from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Any, Protocol

from app.clients.document_schemas import DocumentCandidateResult
from app.observability.logging import get_service_logger
from app.observability.metrics import RetrievalMetrics
from app.retrieval.ranking import canonical_candidate_identity

RERANKER_TIMEOUT = "RERANKER_TIMEOUT"
RERANKER_UNAVAILABLE = "RERANKER_UNAVAILABLE"
RERANKER_INVALID_OUTPUT = "RERANKER_INVALID_OUTPUT"
RERANKER_INPUT_REJECTED = "RERANKER_INPUT_REJECTED"
RERANKER_DEGRADED_EVENT = "reranker_degraded"


class RerankerError(Exception):
    """Typed technical failure. Callers must never relabel Variant A output as B."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass(frozen=True, slots=True)
class RerankPassage:
    """One passage to score; ``passage_id`` must be unique within a request."""

    passage_id: str
    text: str


@dataclass(frozen=True, slots=True)
class RankedPassage:
    passage_id: str
    rerank_score: float
    rank: int


@dataclass(frozen=True, slots=True)
class RerankOutcome:
    reranker_version: str
    ranked: tuple[RankedPassage, ...]
    latency_ms: float


class PairScorer(Protocol):
    """Scores (query, passage) pairs; higher means more relevant."""

    def score(self, query: str, passages: Sequence[str]) -> Sequence[float]: ...


class Reranker(Protocol):
    version: str

    async def rerank(self, query: str, passages: Sequence[RerankPassage]) -> RerankOutcome: ...


class CrossEncoderPairScorer:
    """Lazy ``sentence-transformers`` CrossEncoder; requires the ``reranker`` extra."""

    def __init__(
        self,
        model_id: str,
        *,
        revision: str | None = None,
        max_length: int = 512,
        batch_size: int = 16,
        device: str | None = None,
    ) -> None:
        self._model_id = model_id
        self._revision = revision
        self._max_length = max_length
        self._batch_size = batch_size
        self._device = device
        self._model: Any = None

    def load(self) -> None:
        if self._model is not None:
            return
        try:
            from sentence_transformers import CrossEncoder
        except ImportError as exc:  # optional dependency
            raise RerankerError(RERANKER_UNAVAILABLE) from exc
        try:
            self._model = CrossEncoder(
                self._model_id,
                revision=self._revision,
                max_length=self._max_length,
                device=self._device,
            )
        except Exception as exc:  # model download/load failure
            raise RerankerError(RERANKER_UNAVAILABLE) from exc

    def score(self, query: str, passages: Sequence[str]) -> Sequence[float]:
        self.load()
        pairs = [(query, passage) for passage in passages]
        scores = self._model.predict(
            pairs,
            batch_size=self._batch_size,
            show_progress_bar=False,
            convert_to_numpy=True,
        )
        return [float(value) for value in scores]


class CrossEncoderReranker:
    """Async wrapper that bounds scoring time and validates scorer output."""

    def __init__(
        self,
        scorer: PairScorer,
        *,
        version: str,
        timeout_seconds: float,
        max_candidates: int,
    ) -> None:
        if not version.strip():
            raise ValueError("reranker version must be nonblank")
        if not timeout_seconds > 0 or not math.isfinite(timeout_seconds):
            raise ValueError("reranker timeout must be positive and finite")
        if max_candidates < 1:
            raise ValueError("reranker max_candidates must be positive")
        self.version = version
        self._scorer = scorer
        self._timeout_seconds = timeout_seconds
        self._max_candidates = max_candidates
        # One worker: a timed-out call keeps running in its thread, so a single
        # worker stops abandoned work from piling up behind new requests.
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="reranker")

    def close(self) -> None:
        self._executor.shutdown(wait=False, cancel_futures=True)

    def _validate_input(self, query: str, passages: Sequence[RerankPassage]) -> bool:
        if not isinstance(query, str) or not query.strip():
            return False
        if len(passages) > self._max_candidates:
            return False
        seen: set[str] = set()
        for passage in passages:
            if (
                not isinstance(passage, RerankPassage)
                or not passage.passage_id
                or not passage.text.strip()
                or passage.passage_id in seen
            ):
                return False
            seen.add(passage.passage_id)
        return True

    async def rerank(self, query: str, passages: Sequence[RerankPassage]) -> RerankOutcome:
        if not self._validate_input(query, passages):
            raise RerankerError(RERANKER_INPUT_REJECTED)
        started = time.perf_counter()
        if not passages:
            return RerankOutcome(self.version, (), 0.0)
        texts = [passage.text for passage in passages]
        loop = asyncio.get_running_loop()
        try:
            raw_scores = await asyncio.wait_for(
                loop.run_in_executor(self._executor, self._scorer.score, query, texts),
                timeout=self._timeout_seconds,
            )
        except TimeoutError:
            raise RerankerError(RERANKER_TIMEOUT) from None
        except RerankerError:
            raise
        except Exception as exc:
            raise RerankerError(RERANKER_UNAVAILABLE) from exc

        scores = _validated_scores(raw_scores, len(passages))
        order = sorted(
            range(len(passages)),
            key=lambda index: (-scores[index], passages[index].passage_id),
        )
        ranked = tuple(
            RankedPassage(passages[index].passage_id, scores[index], position)
            for position, index in enumerate(order, start=1)
        )
        latency_ms = (time.perf_counter() - started) * 1000.0
        return RerankOutcome(self.version, ranked, latency_ms)


def _validated_scores(raw_scores: object, expected: int) -> list[float]:
    try:
        scores = [float(value) for value in raw_scores]  # type: ignore[union-attr]
    except (TypeError, ValueError):
        raise RerankerError(RERANKER_INVALID_OUTPUT) from None
    if len(scores) != expected or not all(math.isfinite(value) for value in scores):
        raise RerankerError(RERANKER_INVALID_OUTPUT)
    return scores


def candidate_passage_id(candidate: DocumentCandidateResult) -> str:
    """Stable key built from tenant/course/document version/chunk identity."""
    return json.dumps(canonical_candidate_identity(candidate), separators=(",", ":"))


async def rerank_document_candidates(
    reranker: Reranker,
    query: str,
    candidates: tuple[DocumentCandidateResult, ...],
) -> tuple[tuple[DocumentCandidateResult, ...], RerankOutcome]:
    """Reorder validated, de-duplicated candidates; the result is a permutation of the input."""
    by_id: dict[str, DocumentCandidateResult] = {}
    passages: list[RerankPassage] = []
    for candidate in candidates:
        passage_id = candidate_passage_id(candidate)
        if passage_id in by_id:
            raise RerankerError(RERANKER_INPUT_REJECTED)
        by_id[passage_id] = candidate
        passages.append(RerankPassage(passage_id, candidate.text))
    outcome = await reranker.rerank(query, passages)
    returned = [item.passage_id for item in outcome.ranked]
    if len(returned) != len(by_id) or set(returned) != set(by_id):
        raise RerankerError(RERANKER_INVALID_OUTPUT)
    return tuple(by_id[passage_id] for passage_id in returned), outcome


@dataclass(frozen=True, slots=True)
class RerankDecision:
    """Result of a Variant B rerank attempt.

    ``reranker_degraded`` is true when the reranker failed and the Variant A
    (provider) order was kept. Callers must expose the flag in the response so the
    result is never mistaken for a reranked one.
    """

    candidates: tuple[DocumentCandidateResult, ...]
    reranker_version: str
    reranker_applied: bool
    reranker_degraded: bool
    degraded_reason: str | None
    outcome: RerankOutcome | None


async def _rerank_within(
    reranker: Reranker,
    query: str,
    candidates: tuple[DocumentCandidateResult, ...],
    deadline: float | None,
) -> tuple[tuple[DocumentCandidateResult, ...], RerankOutcome]:
    if deadline is None:
        return await rerank_document_candidates(reranker, query, candidates)
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        raise RerankerError(RERANKER_TIMEOUT)
    try:
        async with asyncio.timeout(remaining):
            return await rerank_document_candidates(reranker, query, candidates)
    except TimeoutError:
        raise RerankerError(RERANKER_TIMEOUT) from None


async def rerank_or_fallback(
    reranker: Reranker,
    query: str,
    candidates: tuple[DocumentCandidateResult, ...],
    *,
    metrics: RetrievalMetrics | None = None,
    deadline: float | None = None,
) -> RerankDecision:
    """Rerank, or keep Variant A order with ``reranker_degraded=True`` on any reranker failure.

    Candidates are the same authorized set either way, so the fallback never widens
    access. Each failure is logged without query or passage text and counted in
    ``retrieval_reranker_requests{outcome="degraded"}``.

    ``deadline`` is an absolute ``time.monotonic()`` value. Running past it is a
    reranker failure like any other, so a slow model cannot turn into a failed request.
    """
    started = time.perf_counter()
    try:
        reordered, outcome = await _rerank_within(reranker, query, candidates, deadline)
    except RerankerError as error:
        duration = time.perf_counter() - started
        if metrics is not None:
            metrics.observe_reranker("degraded", duration, error.code)
        get_service_logger().warning(
            RERANKER_DEGRADED_EVENT,
            extra={
                "retrieval_event": RERANKER_DEGRADED_EVENT,
                "retrieval_fields": {
                    "dependency": "reranker",
                    "outcome": "degraded",
                    "error_code": error.code,
                    "duration_ms": duration * 1000.0,
                },
            },
        )
        return RerankDecision(candidates, reranker.version, False, True, error.code, None)
    if metrics is not None:
        metrics.observe_reranker("applied", time.perf_counter() - started)
    return RerankDecision(reordered, outcome.reranker_version, True, False, None, outcome)


def build_reranker(settings: Any) -> CrossEncoderReranker | None:
    """Build the configured baseline reranker, or ``None`` when it is disabled."""
    if not settings.retrieval_reranker_enabled:
        return None
    scorer = CrossEncoderPairScorer(
        settings.retrieval_reranker_model_id,
        revision=settings.retrieval_reranker_model_revision,
        max_length=settings.retrieval_reranker_max_length,
        batch_size=settings.retrieval_reranker_batch_size,
        device=settings.retrieval_reranker_device,
    )
    return CrossEncoderReranker(
        scorer,
        version=settings.retrieval_reranker_version,
        timeout_seconds=settings.retrieval_reranker_timeout_seconds,
        max_candidates=settings.retrieval_reranker_max_candidates,
    )
