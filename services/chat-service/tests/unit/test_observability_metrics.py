"""Prometheus metrics: bounded labels, outcome accounting, step latency, /metrics."""

from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock

import httpx
import pytest
from prometheus_client import REGISTRY

from app.ai.llm.schemas import LLMResponse
from app.ai.pipeline import AIPipeline, PipelineResult
from app.ai.retrieval.result import RetrievalBatch
from app.core.exceptions import NotFoundException, QuotaExceededException
from app.domain.value_objects.evidence import Evidence
from app.domain.value_objects.tenant_context import TenantContext
from app.integrations.auth_actor_delegation.context import (
    DelegationIssueContext,
    OpaqueActorDelegation,
)
from app.integrations.retrieval_service.exceptions import RetrievalTimeoutException
from app.main import app
from app.observability import metrics
from app.services.chat_service import ChatService
from app.services.errors import ProviderTimeoutError

TENANT, USER, COURSE = "b" * 24, "a" * 24, "c" * 24
CHAT_METRICS = (
    metrics.CHAT_REQUESTS_TOTAL,
    metrics.CHAT_LATENCY_SECONDS,
    metrics.REFUSALS_TOTAL,
    metrics.TECHNICAL_ERRORS_TOTAL,
    metrics.LLM_TOKENS_TOTAL,
)


def value(name: str, **labels) -> float:
    return REGISTRY.get_sample_value(name, labels) or 0.0


class Delta:
    """Read counters before/after: the registry is process-global."""

    def __init__(self, *samples: tuple[str, dict]):
        self.samples = samples

    def __enter__(self):
        self.before = [value(n, **lbl) for n, lbl in self.samples]
        return self

    def __exit__(self, *exc):
        self.after = [value(n, **lbl) for n, lbl in self.samples]
        return False

    def __getitem__(self, index: int) -> float:
        return self.after[index] - self.before[index]


def requests(status):
    return ("chat_requests_total", {"status": status})


def total_count():
    return ("chat_latency_seconds_count", {"step": "total"})


# ------------------------------------------------------------ label policy
def test_no_metric_has_a_course_tenant_or_user_label():
    for metric in CHAT_METRICS:
        names = set(metric._labelnames)
        assert len(names) == 1
        assert not names & {
            "course_id",
            "tenant_id",
            "user_id",
            "conversation_id",
            "request_id",
        }


@pytest.mark.parametrize(
    ("record", "metric_name", "label", "bad"),
    [
        (metrics.record_request, "chat_requests_total", "status", "course-123"),
        (metrics.record_refusal, "chat_refusals_total", "reason", "user typed text"),
        (
            metrics.record_technical_error,
            "chat_technical_errors_total",
            "code",
            "tenant-b",
        ),
    ],
)
def test_unexpected_label_values_collapse_to_a_fixed_bucket(
    record, metric_name, label, bad
):
    fallback = "OTHER" if label == "code" else "other"
    with Delta((metric_name, {label: fallback}), (metric_name, {label: bad})) as d:
        record(bad)
    assert d[0] == 1
    assert d[1] == 0  # the raw value never became a label


def test_step_names_are_bounded_and_negative_durations_ignored():
    with Delta(("chat_latency_seconds_count", {"step": "other"})) as d:
        metrics.observe_step("tenant-x", 0.1)
        metrics.observe_step("total", -1)
    assert d[0] == 1


def test_tokens_only_count_positive_integers():
    with Delta(
        ("chat_llm_tokens_total", {"kind": "prompt"}),
        ("chat_llm_tokens_total", {"kind": "completion"}),
    ) as d:
        metrics.record_tokens({"prompt_tokens": 12, "completion_tokens": 3})
        metrics.record_tokens({"prompt_tokens": True, "completion_tokens": -4})
        metrics.record_tokens(None)
    assert (d[0], d[1]) == (12, 3)


@pytest.mark.parametrize(
    ("exc", "expected"),
    [
        (QuotaExceededException("q"), ("quota_exceeded", None)),
        (NotFoundException("missing"), ("client_error", None)),
        (ProviderTimeoutError(), ("technical_error", "LLM_UPSTREAM_TIMEOUT")),
        (RetrievalTimeoutException("t"), ("technical_error", "RETRIEVAL_TIMEOUT")),
        (RuntimeError("boom"), ("technical_error", "UNHANDLED")),
    ],
)
def test_failure_classification(exc, expected):
    assert metrics.classify_failure(exc) == expected


# ------------------------------------------------------------ ChatService
def _pipeline(state="answered", metadata=None, error=None):
    pipeline = AsyncMock()
    if error is not None:
        pipeline.run.side_effect = error
    else:
        pipeline.run.return_value = PipelineResult(
            result_state=state,
            answer="ok",
            citations=[],
            metadata=metadata or {},
        )
    return pipeline


def _service(pipeline, **kwargs):
    uow = AsyncMock()
    uow.conversations.get_by_id.return_value = None
    return ChatService(pipeline=pipeline, uow=uow, **kwargs), uow


def _context():
    return TenantContext(TENANT, USER, COURSE, "req-1")


@pytest.mark.asyncio
async def test_answered_is_counted_once_with_tokens_and_total_latency():
    service, _ = _service(
        _pipeline(metadata={"prompt_tokens": 7, "completion_tokens": 2})
    )
    with Delta(
        requests("answered"),
        total_count(),
        ("chat_llm_tokens_total", {"kind": "prompt"}),
    ) as d:
        await service.answer_question(_context(), "q")
    assert (d[0], d[1], d[2]) == (1, 1, 7)


@pytest.mark.asyncio
async def test_refusal_is_counted_with_its_reason():
    service, _ = _service(
        _pipeline("insufficient_evidence", {"reason": "semantic_refusal"})
    )
    with Delta(
        requests("insufficient_evidence"),
        ("chat_refusals_total", {"reason": "semantic_refusal"}),
        requests("answered"),
    ) as d:
        await service.answer_question(_context(), "q")
    assert (d[0], d[1], d[2]) == (1, 1, 0)


@pytest.mark.asyncio
async def test_technical_error_is_counted_with_its_code_and_reraised():
    service, _ = _service(_pipeline(error=ProviderTimeoutError()))
    with (
        Delta(
            requests("technical_error"),
            ("chat_technical_errors_total", {"code": "LLM_UPSTREAM_TIMEOUT"}),
            total_count(),
        ) as d,
        pytest.raises(ProviderTimeoutError),
    ):
        await service.answer_question(_context(), "q")
    assert (d[0], d[1], d[2]) == (1, 1, 1)


@pytest.mark.asyncio
async def test_unknown_conversation_is_a_client_error_not_a_technical_error():
    service, _ = _service(_pipeline())
    with (
        Delta(requests("client_error"), requests("technical_error")) as d,
        pytest.raises(NotFoundException),
    ):
        await service.answer_question(_context(), "q", conversation_id="conv-x")
    assert (d[0], d[1]) == (1, 0)


@pytest.mark.asyncio
async def test_quota_rejection_is_counted_and_never_reaches_the_pipeline():
    usage = AsyncMock()
    usage.count_since.return_value = 5
    pipeline = _pipeline()
    service, _ = _service(pipeline, usage_repo=usage, tenant_daily_request_limit=5)
    with (
        Delta(requests("quota_exceeded"), requests("technical_error")) as d,
        pytest.raises(QuotaExceededException),
    ):
        await service.answer_question(_context(), "q")
    assert (d[0], d[1]) == (1, 0)
    pipeline.run.assert_not_awaited()


@pytest.mark.asyncio
async def test_failure_while_persisting_is_not_counted_as_an_answer():
    service, uow = _service(_pipeline())
    uow.commit.side_effect = RuntimeError("write conflict")
    with (
        Delta(
            requests("answered"),
            requests("technical_error"),
            ("chat_technical_errors_total", {"code": "UNHANDLED"}),
        ) as d,
        pytest.raises(RuntimeError),
    ):
        await service.answer_question(_context(), "q")
    assert (d[0], d[1], d[2]) == (0, 1, 1)


# ------------------------------------------------------------ pipeline steps
class _Auth:
    async def issue(self, _context):
        return OpaqueActorDelegation("ref"), datetime.now(UTC) + timedelta(seconds=60)

    async def revoke(self, _reference):
        return None


class _Retrieval:
    def __init__(self, evidence):
        self.evidence = evidence

    async def retrieve(self, request, _reference):
        return RetrievalBatch(
            request.request_id, "A", "r1", "i1", "e1", tuple(self.evidence)
        )


async def _run_pipeline(evidence, llm):
    pipeline = AIPipeline(
        retrieval_client=_Retrieval(evidence),
        llm_provider=llm,
        auth_delegation_client=_Auth(),
    )
    return await pipeline.run(
        "Câu hỏi?",
        _context(),
        DelegationIssueContext(TENANT, COURSE, USER, "req-1", "tokenAdmin=x", "csrf"),
    )


KNOWN_METADATA_KEYS = {
    "variant",
    "retriever_version",
    "index_version",
    "embedding_model_version",
    "request_id",
    "candidates_count",
    "latency_ms",
    "llm_called",
    "reranker_version",
    "llm_model",
    "prompt_version",
    "reason",
    "model",
    "prompt_tokens",
    "completion_tokens",
    "total_tokens",
    "llm_attempts",
}


@pytest.mark.asyncio
async def test_pipeline_records_retrieval_and_llm_steps_without_changing_metadata():
    evidence = [
        Evidence(
            evidence_id="ev-1",
            document_id="d",
            document_name="D",
            text="Dependency Injection supplies dependencies from outside.",
            rank=1,
        )
    ]
    llm = AsyncMock()
    llm.generate.return_value = LLMResponse(
        content="Dependency Injection supplies dependencies from outside [1].",
        model="m",
    )
    with Delta(
        ("chat_latency_seconds_count", {"step": "retrieval"}),
        ("chat_latency_seconds_count", {"step": "llm"}),
    ) as d:
        result = await _run_pipeline(evidence, llm)
    assert result.result_state == "answered"
    assert (d[0], d[1]) == (1, 1)
    assert set(result.metadata) <= KNOWN_METADATA_KEYS


@pytest.mark.asyncio
async def test_no_llm_step_is_recorded_when_there_is_no_evidence():
    llm = AsyncMock()
    with Delta(
        ("chat_latency_seconds_count", {"step": "retrieval"}),
        ("chat_latency_seconds_count", {"step": "llm"}),
    ) as d:
        result = await _run_pipeline([], llm)
    assert result.result_state == "insufficient_evidence"
    assert (d[0], d[1]) == (1, 0)
    llm.generate.assert_not_awaited()


# ------------------------------------------------------------ /metrics
@pytest.mark.asyncio
async def test_metrics_endpoint_serves_exposition_and_is_not_public_api():
    metrics.record_request("answered")
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.get("/metrics")
        versioned = await client.get("/api/v1/metrics")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/plain")
    for name in (
        "chat_requests_total",
        "chat_latency_seconds_bucket",
        "chat_refusals_total",
        "chat_technical_errors_total",
        "chat_llm_tokens_total",
    ):
        assert name in response.text
    assert versioned.status_code == 404
    assert "/metrics" not in app.openapi()["paths"]


@pytest.mark.asyncio
async def test_exposition_never_carries_identifiers():
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        text = (await client.get("/metrics")).text
    chat_lines = [line for line in text.splitlines() if line.startswith("chat_")]
    assert chat_lines
    for line in chat_lines:
        for forbidden in ("course_id", "tenant", "user", TENANT, USER, COURSE):
            assert forbidden not in line
