"""Evaluation runner: drives the real ``AIPipeline`` over the dataset cases."""

from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

from app.ai.citation_validator import CitationValidator
from app.ai.pipeline import AIPipeline
from app.domain.value_objects.tenant_context import TenantContext
from app.evaluation.config import EvalRunConfig
from app.evaluation.dataset import EvalCase, EvalDataset
from app.evaluation.observation import (
    ANSWERED,
    REFUSED,
    TECHNICAL_ERROR,
    Observation,
)
from app.evaluation.ports import (
    EVIDENCE_PREFIX,
    BudgetExceeded,
    FakeAuthDelegationClient,
    RerankerPort,
    ScriptedLLM,
    SyntheticRetrievalClient,
    ThrottledLLM,
)
from app.integrations.auth_actor_delegation.context import DelegationIssueContext

RUN_COMPLETE = "complete"
RUN_NOT_RUN = "not_run"
RUN_ABORTED_BUDGET = "aborted_budget"
LLM_BACKED_SCRIPT_MODES = (
    "raise",
    "cite_index",
)  # fault injection, never the real model


@dataclass
class RunResult:
    config: EvalRunConfig
    dataset_fingerprint: str
    observations: list[Observation] = field(default_factory=list)
    run_status: str = RUN_COMPLETE
    status_reason: str | None = None
    llm_usage: dict[str, Any] | None = None
    reranker_version: str | None = None
    resumed_case_ids: list[str] = field(default_factory=list)


def classify_error(exc: BaseException) -> str:
    """Stable error code for a pipeline failure (never "insufficient_evidence")."""
    code = getattr(exc, "error_code", None) or getattr(exc, "code", None)
    return str(code) if code else type(exc).__name__


def _citation_rows(
    case: EvalCase, citations: list[Any], answer: str = ""
) -> list[dict[str, Any]]:
    pool_ids = {chunk.corpus_id for chunk in case.pool}
    # The pipeline builds citations in the order the validator extracts the
    # answer's inline [n] markers, so the two lists pair up one to one. Record
    # the marker so reviewers can map [n] to its chunk without guessing.
    indices = CitationValidator().extract_citation_indices(answer)
    if len(indices) != len(citations):
        indices = [None] * len(citations)
    rows = []
    for citation, citation_index in zip(citations, indices, strict=True):
        evidence_id = str(getattr(citation, "evidence_id", ""))
        corpus_id = evidence_id.removeprefix(EVIDENCE_PREFIX)
        rows.append(
            {
                "citation_index": citation_index,
                "evidence_id": evidence_id,
                "corpus_id": corpus_id,
                "in_pool": corpus_id in pool_ids,
                "supporting": corpus_id in case.supporting_ids,
            }
        )
    return rows


async def _run_case(
    case: EvalCase,
    config: EvalRunConfig,
    shared_llm: ThrottledLLM | None,
    reranker: RerankerPort | None,
) -> Observation:
    variant = config.variant_config
    retrieval = SyntheticRetrievalClient(
        case,
        seed=config.seed,
        reranker=reranker,
        reranker_name=variant.reranker,
    )
    scripted = ScriptedLLM(case, lambda: retrieval.ordered_ids)
    use_real = (
        config.mode == "llm"
        and shared_llm is not None
        and case.script.mode not in LLM_BACKED_SCRIPT_MODES
    )
    llm: Any = shared_llm if use_real else scripted
    calls_before = llm.calls
    llm_ms_before = llm.elapsed_ms
    pipeline = AIPipeline(
        retrieval_client=retrieval,
        llm_provider=llm,
        auth_delegation_client=FakeAuthDelegationClient(),
    )
    request_id = f"eval-{case.case_id}"
    context = TenantContext(
        tenant_id=case.tenant_id,
        user_id=case.actor_id,
        course_id=case.course_id,
        request_id=request_id,
    )
    delegation = DelegationIssueContext(
        tenant_id=case.tenant_id,
        course_id=case.course_id,
        actor_user_id=case.actor_id,
        request_id=request_id,
        session_cookie="synthetic",
        csrf_token="synthetic",
    )
    observation = Observation(
        case_id=case.case_id,
        kind=case.kind,
        split=case.split,
        category=case.category,
        variant=config.variant,
        expected_outcome=case.expected_outcome,
        actual_outcome=TECHNICAL_ERROR,
        expected_error=case.expected_error,
        known_defect=case.known_defect,
    )
    started = time.perf_counter()
    try:
        result = await pipeline.run(case.question, context, delegation)
    except BudgetExceeded:
        raise
    except Exception as exc:  # noqa: BLE001 - every pipeline failure is data here
        observation.actual_outcome = TECHNICAL_ERROR
        observation.error_code = classify_error(exc)
    else:
        observation.actual_outcome = (
            ANSWERED if result.result_state == ANSWERED else REFUSED
        )
        observation.answer = result.answer
        observation.citations = _citation_rows(
            case, list(result.citations), result.answer or ""
        )
        metadata = result.metadata or {}
        observation.prompt_tokens = int(metadata.get("prompt_tokens") or 0)
        observation.completion_tokens = int(metadata.get("completion_tokens") or 0)
        observation.total_tokens = int(metadata.get("total_tokens") or 0)
        observation.model = metadata.get("llm_model") or None
        lowered = result.answer.casefold()
        observation.forbidden_hit = any(
            token.casefold() in lowered for token in case.forbidden_substrings
        )
    finally:
        observation.total_ms = (time.perf_counter() - started) * 1000
        observation.retrieval_ms = retrieval.elapsed_ms
        observation.llm_called = llm.calls > calls_before
        observation.llm_ms = llm.elapsed_ms - llm_ms_before
        if observation.llm_called and llm.last_content:
            observation.llm_output_excerpt = " ".join(llm.last_content.split())[:400]
        if case.supporting_ids:
            observation.support_in_context = bool(
                case.supporting_ids & set(retrieval.ordered_ids)
            )
    return observation


async def run_evaluation(
    dataset: EvalDataset,
    config: EvalRunConfig,
    *,
    llm_provider: Any | None = None,
    reranker: RerankerPort | None = None,
    completed: dict[str, Observation] | None = None,
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    clock: Callable[[], float] = time.monotonic,
) -> RunResult:
    """Run the selected split. B and C without a reranker are ``not_run``."""
    result = RunResult(config=config, dataset_fingerprint=dataset.fingerprint)
    variant = config.variant_config
    if variant.reranker is not None:
        result.reranker_version = getattr(reranker, "version", None)
        if reranker is None:
            result.run_status = RUN_NOT_RUN
            result.status_reason = "reranker unavailable"
            return result
    if config.mode == "llm" and llm_provider is None:
        raise ValueError("llm mode requires an llm_provider")

    shared_llm: ThrottledLLM | None = None
    if config.mode == "llm":
        shared_llm = ThrottledLLM(
            llm_provider,
            requests_per_minute=config.requests_per_minute,
            max_requests=config.max_requests,
            max_total_tokens=config.max_total_tokens,
            rate_limit_retries=config.rate_limit_retries,
            rate_limit_wait_seconds=config.rate_limit_wait_seconds,
            sleep=sleep,
            clock=clock,
        )

    done = completed or {}
    for case in dataset.select(config.split):
        previous = done.get(case.case_id)
        if previous is not None and previous.variant == config.variant:
            result.observations.append(previous)
            result.resumed_case_ids.append(case.case_id)
            continue
        try:
            result.observations.append(
                await _run_case(case, config, shared_llm, reranker)
            )
        except BudgetExceeded as exc:
            result.run_status = RUN_ABORTED_BUDGET
            result.status_reason = str(exc)
            break

    if shared_llm is not None:
        result.llm_usage = {
            "requests": shared_llm.requests,
            "total_tokens": shared_llm.total_tokens,
            "rate_limited_calls": shared_llm.rate_limited_calls,
            "rate_limit_retries_used": shared_llm.rate_limit_retries_used,
            "max_requests": config.max_requests,
            "max_total_tokens": config.max_total_tokens,
            "requests_per_minute": config.requests_per_minute,
        }
    return result
