import asyncio
import threading
from collections.abc import Sequence

import pytest

from app.clients.document_schemas import DocumentCandidateResult
from app.core.config import Settings
from app.retrieval.reranker import (
    RERANKER_INPUT_REJECTED,
    RERANKER_INVALID_OUTPUT,
    RERANKER_TIMEOUT,
    RERANKER_UNAVAILABLE,
    CrossEncoderPairScorer,
    CrossEncoderReranker,
    RerankerError,
    RerankPassage,
    build_reranker,
    candidate_passage_id,
    rerank_document_candidates,
)


class KeywordScorer:
    """Deterministic fixture scorer: counts query words present in the passage."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, tuple[str, ...]]] = []

    def score(self, query: str, passages: Sequence[str]) -> Sequence[float]:
        self.calls.append((query, tuple(passages)))
        words = set(query.lower().split())
        return [float(sum(word in passage.lower() for word in words)) for passage in passages]


class FixedScorer:
    def __init__(self, scores: object) -> None:
        self._scores = scores

    def score(self, query: str, passages: Sequence[str]) -> object:
        return self._scores


class BlockingScorer:
    def __init__(self) -> None:
        self.release = threading.Event()

    def score(self, query: str, passages: Sequence[str]) -> Sequence[float]:
        self.release.wait(timeout=5)
        return [0.0 for _ in passages]


class FailingScorer:
    def score(self, query: str, passages: Sequence[str]) -> Sequence[float]:
        raise RuntimeError("model crashed")


def _reranker(scorer, *, timeout: float = 1.0, max_candidates: int = 20) -> CrossEncoderReranker:
    return CrossEncoderReranker(
        scorer, version="rerank-test-v1", timeout_seconds=timeout, max_candidates=max_candidates
    )


def _candidate(chunk_id: str, text: str, rank: int) -> DocumentCandidateResult:
    return DocumentCandidateResult(
        tenant_id="tenant-a",
        course_id="course-a",
        chunk_id=chunk_id,
        document_id="doc-1",
        document_version=1,
        document_name="Doc 1",
        page_from=1,
        page_to=1,
        text=text,
        retrieval_score=1.0 / rank,
        rank=rank,
    )


PASSAGES = (
    RerankPassage("p1", "unrelated text about networking"),
    RerankPassage("p2", "dependency injection makes testing easier"),
    RerankPassage("p3", "testing with injection"),
)


async def test_reorders_by_score_and_reports_version() -> None:
    outcome = await _reranker(KeywordScorer()).rerank("dependency injection testing", PASSAGES)

    assert [item.passage_id for item in outcome.ranked] == ["p2", "p3", "p1"]
    assert [item.rank for item in outcome.ranked] == [1, 2, 3]
    assert outcome.ranked[0].rerank_score == 3.0
    assert outcome.reranker_version == "rerank-test-v1"
    assert outcome.latency_ms >= 0


async def test_order_is_repeatable_and_ties_break_by_passage_id() -> None:
    passages = (RerankPassage("b", "x"), RerankPassage("a", "y"), RerankPassage("c", "z"))
    reranker = _reranker(FixedScorer([1.0, 1.0, 2.0]))

    first = await reranker.rerank("q", passages)

    assert [item.passage_id for item in first.ranked] == ["c", "a", "b"]
    repeat = await reranker.rerank("q", passages)
    assert repeat.ranked == first.ranked


async def test_empty_input_returns_empty_without_scoring() -> None:
    scorer = KeywordScorer()
    outcome = await _reranker(scorer).rerank("query", ())

    assert outcome.ranked == ()
    assert scorer.calls == []


@pytest.mark.parametrize(
    "query, passages",
    [
        ("   ", PASSAGES),
        ("q", (RerankPassage("p1", "a"), RerankPassage("p1", "b"))),
        ("q", (RerankPassage("", "a"),)),
        ("q", (RerankPassage("p1", "  "),)),
    ],
)
async def test_rejects_invalid_input(query: str, passages) -> None:
    with pytest.raises(RerankerError) as error:
        await _reranker(KeywordScorer()).rerank(query, passages)
    assert error.value.code == RERANKER_INPUT_REJECTED


async def test_rejects_more_candidates_than_limit() -> None:
    with pytest.raises(RerankerError) as error:
        await _reranker(KeywordScorer(), max_candidates=2).rerank("q", PASSAGES)
    assert error.value.code == RERANKER_INPUT_REJECTED


@pytest.mark.parametrize(
    "scores", [[1.0, 2.0], [1.0, 2.0, 3.0, 4.0], [1.0, float("nan"), 0.0], None, ["x", 1, 2]]
)
async def test_rejects_invalid_scorer_output(scores) -> None:
    with pytest.raises(RerankerError) as error:
        await _reranker(FixedScorer(scores)).rerank("q", PASSAGES)
    assert error.value.code == RERANKER_INVALID_OUTPUT


async def test_timeout_is_a_typed_error() -> None:
    scorer = BlockingScorer()
    reranker = _reranker(scorer, timeout=0.05)
    try:
        with pytest.raises(RerankerError) as error:
            await reranker.rerank("q", PASSAGES)
        assert error.value.code == RERANKER_TIMEOUT
    finally:
        scorer.release.set()
        reranker.close()


async def test_model_failure_is_unavailable() -> None:
    with pytest.raises(RerankerError) as error:
        await _reranker(FailingScorer()).rerank("q", PASSAGES)
    assert error.value.code == RERANKER_UNAVAILABLE


async def test_document_candidates_output_is_permutation_of_authorized_input() -> None:
    candidates = (
        _candidate("c1", "networking basics", 1),
        _candidate("c2", "dependency injection and testing", 2),
        _candidate("c3", "injection", 3),
    )
    scorer = KeywordScorer()

    reordered, outcome = await rerank_document_candidates(
        _reranker(scorer), "dependency injection testing", candidates
    )

    assert [item.chunk_id for item in reordered] == ["c2", "c3", "c1"]
    assert set(reordered) == set(candidates)
    assert len(reordered) == len(candidates)
    assert scorer.calls == [
        ("dependency injection testing", tuple(item.text for item in candidates))
    ]
    assert outcome.ranked[0].passage_id == candidate_passage_id(candidates[1])


async def test_document_candidates_reject_duplicate_identity() -> None:
    candidate = _candidate("c1", "text", 1)
    with pytest.raises(RerankerError) as error:
        await rerank_document_candidates(_reranker(KeywordScorer()), "q", (candidate, candidate))
    assert error.value.code == RERANKER_INPUT_REJECTED


class InjectingReranker:
    """A misbehaving reranker that tries to add a passage it was not given."""

    version = "bad"

    async def rerank(self, query, passages):
        from app.retrieval.reranker import RankedPassage, RerankOutcome

        ranked = tuple(RankedPassage(p.passage_id, 0.0, i) for i, p in enumerate(passages, 1))
        extra = RankedPassage("injected", 9.0, len(ranked) + 1)
        return RerankOutcome("bad", ranked + (extra,), 0.0)


async def test_document_candidates_reject_added_passages() -> None:
    with pytest.raises(RerankerError) as error:
        await rerank_document_candidates(InjectingReranker(), "q", (_candidate("c1", "text", 1),))
    assert error.value.code == RERANKER_INVALID_OUTPUT


def test_reranker_disabled_by_default() -> None:
    settings = Settings(_env_file=None)
    assert settings.retrieval_reranker_enabled is False
    assert build_reranker(settings) is None


def test_build_reranker_uses_configuration_without_loading_model() -> None:
    settings = Settings(
        _env_file=None,
        retrieval_reranker_enabled=True,
        retrieval_reranker_version="rerank-b-test",
        retrieval_reranker_timeout_seconds=1.5,
        retrieval_reranker_max_candidates=30,
    )
    reranker = build_reranker(settings)
    try:
        assert reranker is not None
        assert reranker.version == "rerank-b-test"
    finally:
        reranker.close()


@pytest.mark.parametrize(
    "overrides",
    [
        {"retrieval_reranker_enabled": True, "retrieval_reranker_version": " "},
        {"retrieval_reranker_enabled": True, "retrieval_reranker_model_id": ""},
        {"retrieval_max_k": 50, "retrieval_reranker_max_candidates": 60},
        {"retrieval_reranker_timeout_seconds": 9.0},
    ],
)
def test_invalid_reranker_settings_are_rejected(overrides) -> None:
    with pytest.raises(ValueError):
        Settings(_env_file=None, **overrides)


def test_missing_optional_dependency_is_unavailable(monkeypatch) -> None:
    import builtins

    real_import = builtins.__import__

    def fake_import(name, *args, **kwargs):
        if name == "sentence_transformers":
            raise ImportError(name)
        return real_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", fake_import)
    with pytest.raises(RerankerError) as error:
        CrossEncoderPairScorer("some/model").load()
    assert error.value.code == RERANKER_UNAVAILABLE


def test_event_loop_is_not_blocked_while_scoring() -> None:
    async def scenario() -> bool:
        scorer = BlockingScorer()
        reranker = _reranker(scorer, timeout=2.0)
        task = asyncio.create_task(reranker.rerank("q", PASSAGES))
        await asyncio.sleep(0.01)
        progressed = not task.done()
        scorer.release.set()
        await task
        reranker.close()
        return progressed

    assert asyncio.run(scenario()) is True


def _counter(metrics, outcome: str, error_code: str) -> float:
    value = metrics.registry.get_sample_value(
        "retrieval_reranker_requests_total", {"outcome": outcome, "error_code": error_code}
    )
    return value or 0.0


async def test_fallback_applies_rerank_when_healthy() -> None:
    from app.observability.metrics import RetrievalMetrics
    from app.retrieval.reranker import rerank_or_fallback

    metrics = RetrievalMetrics()
    candidates = (_candidate("c1", "networking", 1), _candidate("c2", "injection testing", 2))

    decision = await rerank_or_fallback(
        _reranker(KeywordScorer()), "injection testing", candidates, metrics=metrics
    )

    assert decision.reranker_applied is True
    assert decision.reranker_degraded is False
    assert decision.degraded_reason is None
    assert [item.chunk_id for item in decision.candidates] == ["c2", "c1"]
    assert decision.reranker_version == "rerank-test-v1"
    assert _counter(metrics, "applied", "none") == 1


@pytest.mark.parametrize(
    "scorer, code",
    [
        (FailingScorer(), RERANKER_UNAVAILABLE),
        (FixedScorer([float("nan"), 1.0]), RERANKER_INVALID_OUTPUT),
    ],
)
async def test_fallback_keeps_variant_a_order_with_flag_log_and_metric(scorer, code) -> None:
    import logging

    from app.observability.metrics import RetrievalMetrics
    from app.retrieval.reranker import rerank_or_fallback

    metrics = RetrievalMetrics()
    candidates = (_candidate("c1", "secret passage one", 1), _candidate("c2", "two", 2))

    class _Capture(logging.Handler):
        def __init__(self) -> None:
            super().__init__(logging.WARNING)
            self.records: list[logging.LogRecord] = []

        def emit(self, record: logging.LogRecord) -> None:
            self.records.append(record)

    capture = _Capture()
    logger = logging.getLogger("retrieval_service")
    logger.addHandler(capture)
    try:
        decision = await rerank_or_fallback(
            _reranker(scorer), "private query", candidates, metrics=metrics
        )
    finally:
        logger.removeHandler(capture)

    assert decision.candidates == candidates
    assert decision.reranker_applied is False
    assert decision.reranker_degraded is True
    assert decision.degraded_reason == code
    assert decision.outcome is None
    assert _counter(metrics, "degraded", code) == 1
    records = [
        r for r in capture.records if getattr(r, "retrieval_event", "") == "reranker_degraded"
    ]
    assert len(records) == 1
    assert records[0].retrieval_fields["error_code"] == code
    logged = repr(records[0].__dict__)
    assert "private query" not in logged
    assert "secret passage" not in logged


async def test_fallback_on_timeout() -> None:
    from app.observability.metrics import RetrievalMetrics
    from app.retrieval.reranker import rerank_or_fallback

    metrics = RetrievalMetrics()
    scorer = BlockingScorer()
    reranker = _reranker(scorer, timeout=0.05)
    candidates = (_candidate("c1", "a", 1), _candidate("c2", "b", 2))
    try:
        decision = await rerank_or_fallback(reranker, "q", candidates, metrics=metrics)
    finally:
        scorer.release.set()
        reranker.close()

    assert decision.candidates == candidates
    assert decision.reranker_degraded is True
    assert decision.degraded_reason == RERANKER_TIMEOUT
    assert _counter(metrics, "degraded", RERANKER_TIMEOUT) == 1


def test_default_reranker_timeout_is_four_seconds_for_cpu() -> None:
    assert Settings(_env_file=None).retrieval_reranker_timeout_seconds == 4.0
