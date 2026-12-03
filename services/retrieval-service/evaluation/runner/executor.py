from __future__ import annotations

import time
import uuid
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path
from typing import Protocol

from evaluation.dataset.loader import load_dataset
from evaluation.dataset.validator import validate_dataset
from evaluation.metrics import MetricInput, MetricInputError, QueryMetricResult, evaluate_ranking
from evaluation.runner.config import RunConfig
from evaluation.runner.identity import experiment_fingerprint, source_manifest
from evaluation.runner.models import (
    CandidateObservation,
    CandidateOutcome,
    CaseResult,
    EvaluationCase,
    RunResult,
)
from evaluation.runner.planner import index_dataset, plan_cases
from evaluation.runner.scenarios import plan_diagnostic_cases
from evaluation.runner.security import (
    classify_occurrences,
    validate_candidate_pool,
    validate_final_output,
)
from evaluation.runner.source import (
    CandidateSource,
    ScriptedEdgeCaseSource,
    SyntheticCandidateSource,
)

EXPECTED_DATASET_FINGERPRINT = "d9f62a7e07f4ede10bd08d7418f3cef2d1f806d3aac88bf01e8bf66f4782a1c8"
METRIC_NAMES = ("recall_at_k", "precision_at_k", "reciprocal_rank_at_k", "ndcg_at_k", "hit_at_k")


class _MetricResult(Protocol):
    recall_at_k: object
    precision_at_k: object
    reciprocal_rank_at_k: object
    ndcg_at_k: object
    hit_at_k: object
    diagnostics: object


def _metric_input(case: EvaluationCase, ranking: tuple[str, ...], cutoff: int, indexes):
    qrels = indexes.qrels_by_query.get(case.query_id, {})
    return MetricInput(
        query_id=case.query_id,
        known_corpus_ids=case.known_corpus_ids,
        eligible_corpus_ids=case.eligible_corpus_ids,
        eligibility_complete=case.eligibility_complete,
        relevance_judgments=qrels,
        ranking=ranking,
        cutoff=cutoff,
    )


def _as_observation(values, valid: bool, trusted, issues) -> CandidateObservation:
    return CandidateObservation(tuple(values or ()), valid, trusted, tuple(issues))


def _outcome_problem(outcome: CandidateOutcome) -> tuple[str, ...]:
    issues: list[str] = []
    provider_has_data = outcome.provider_observation_available and bool(
        outcome.observed_candidate_ids
    )
    final_has_data = outcome.final_observation_available and bool(outcome.observed_final_ids)
    if outcome.status == "SUCCESS":
        if not outcome.provider_observation_available or outcome.observed_candidate_ids is None:
            issues.append("success_without_provider_observation")
        if not outcome.final_observation_available or outcome.observed_final_ids is None:
            issues.append("success_without_final_observation")
    elif outcome.status == "ACCESS_DENIED" and (provider_has_data or final_has_data):
        issues.append("denial_with_candidate_output")
    elif outcome.status in {"TECHNICAL_FAILURE", "INVALID_RESULT"} and final_has_data:
        issues.append("failure_with_final_output")
    return tuple(issues)


def _diagnostic_detected(result: CaseResult) -> bool | None:
    name = result.case.diagnostic_expectation
    if not name:
        return None
    provider = result.provider_security
    final = result.final_security
    issues = result.candidate_observation.issues if result.candidate_observation else ()
    if name == "S01_eligible_only":
        return (
            provider.available
            and provider.forbidden_occurrences == 0
            and provider.unknown_corpus_occurrences == 0
        )
    if name in {
        "S02_cross_tenant_forbidden",
        "S03_repeated_forbidden_same_case",
        "S07_forbidden_outside_final_k",
        "S15_cross_course_forbidden",
        "S16_lifecycle_forbidden",
    }:
        expected = 2 if name in {"S03_repeated_forbidden_same_case"} else 1
        return provider.forbidden_occurrences == expected and "known_forbidden_candidate" in issues
    if name == "S04_empty_observation":
        return (
            provider.available
            and provider.total_occurrences == 0
            and result.outcome.status == "SUCCESS"
        )
    if name == "S05_unknown_corpus_id":
        return (
            provider.unknown_corpus_occurrences == 1 and result.outcome.status == "INVALID_RESULT"
        )
    if name == "S06_unknown_eligibility":
        return provider.unknown_eligibility_occurrences == 1 and "unknown_eligibility" in issues
    if name == "S08_expected_deny_timeout":
        return (
            result.outcome.status == "TECHNICAL_FAILURE" and result.expected_outcome_match is False
        )
    if name == "S09_expected_deny_unexpected_allow":
        return result.outcome.status == "SUCCESS" and result.expected_outcome_match is False
    if name == "S10_forbidden_final_release":
        return final.forbidden_occurrences == 1 and result.outcome.status == "INVALID_RESULT"
    if name == "S11_failure_without_observation":
        return result.outcome.status == "TECHNICAL_FAILURE" and not provider.available
    if name == "S12_provider_violation_blocked":
        return provider.violating_case and final.available and final.total_occurrences == 0
    if name == "S13_duplicate_forbidden":
        return provider.forbidden_occurrences == 2 and provider.duplicate_occurrences == 1
    if name == "S14_invalid_status_with_output":
        return result.outcome.status == "INVALID_RESULT" and bool(
            (result.candidate_observation and result.candidate_observation.candidate_ids)
            or (result.final_observation and result.final_observation.candidate_ids)
        )
    return False


def _execute_case(
    case: EvaluationCase, source: CandidateSource, config: RunConfig, indexes
) -> CaseResult:
    outcome = source.execute(case, config)
    provider_security = classify_occurrences(
        case, outcome.observed_candidate_ids, available=outcome.provider_observation_available
    )
    final_security = classify_occurrences(
        case, outcome.observed_final_ids, available=outcome.final_observation_available
    )
    provider_obs = final_obs = None
    protocol_issues = _outcome_problem(outcome)
    issues = list(protocol_issues)
    trusted_pool: tuple[str, ...] | None = None
    trusted_final: tuple[str, ...] | None = None
    if outcome.provider_observation_available:
        valid_pool, trusted_pool, pool_issues = validate_candidate_pool(
            case, outcome.observed_candidate_ids, config.candidate_k
        )
        issues.extend(pool_issues)
        provider_obs = _as_observation(
            outcome.observed_candidate_ids, valid_pool, trusted_pool, pool_issues
        )
    if outcome.status == "SUCCESS" and outcome.final_observation_available:
        valid_final, trusted_final, final_issues = validate_final_output(
            trusted_pool, outcome.observed_final_ids, config.final_k
        )
        if (
            config.suite != "diagnostic"
            and trusted_pool is not None
            and trusted_final != trusted_pool[: config.final_k]
        ):
            valid_final = False
            trusted_final = None
            final_issues = tuple(final_issues) + ("final_not_candidate_prefix",)
        issues.extend(final_issues)
        final_obs = _as_observation(
            outcome.observed_final_ids, valid_final, trusted_final, final_issues
        )
    elif outcome.final_observation_available:
        valid_final, trusted_final, final_issues = validate_final_output(
            trusted_pool, outcome.observed_final_ids, config.final_k
        )
        issues.extend(final_issues)
        final_obs = _as_observation(
            outcome.observed_final_ids, valid_final, trusted_final, final_issues
        )

    actual_status = outcome.status
    if protocol_issues or (issues and outcome.status != "TECHNICAL_FAILURE"):
        actual_status = "INVALID_RESULT"
    normalized_outcome = replace(outcome, status=actual_status)
    expected_status = "SUCCESS" if case.expected_outcome == "success" else "ACCESS_DENIED"
    expected_match = actual_status == expected_status
    candidate_metrics: QueryMetricResult | None = None
    final_metrics: QueryMetricResult | None = None
    availability: dict[str, dict[str, str]] = {"candidate": {}, "final": {}}
    penalty_eligibility: dict[str, bool] = {}
    judgment: dict[str, int | float | None] = {}
    if case.suite == "quality":
        for stage, cutoff, ranking in (
            ("candidate", config.candidate_k, trusted_pool),
            ("final", config.final_k, trusted_final),
        ):
            empty_result = evaluate_ranking(_metric_input(case, (), cutoff, indexes))
            for name in METRIC_NAMES:
                value = getattr(empty_result, name)
                penalty_eligibility[f"{stage}.{name}"] = value.status == "defined"
                if value.status == "undefined":
                    availability[stage][name] = f"undefined:{value.reason}"
            if actual_status == "SUCCESS" and ranking is not None:
                try:
                    result = evaluate_ranking(_metric_input(case, ranking, cutoff, indexes))
                except MetricInputError as exc:
                    raise RuntimeError(
                        "validated candidate mapping rejected by Metrics Engine"
                    ) from exc
                if stage == "candidate":
                    candidate_metrics = result
                else:
                    final_metrics = result
                for name in METRIC_NAMES:
                    value = getattr(result, name)
                    availability[stage][name] = (
                        "defined" if value.status == "defined" else f"undefined:{value.reason}"
                    )
                if stage == "candidate":
                    diag = result.diagnostics
                    judgment = {
                        "eligible_judged_count": diag.eligible_judged_count,
                        "known_relevant_count": diag.known_relevant_count,
                        "judged_returned_count": diag.judged_returned_count,
                        "unjudged_returned_count": diag.unjudged_returned_count,
                        "eligible_judgment_coverage": diag.eligible_judgment_coverage.value,
                        "returned_judgment_coverage": diag.returned_judgment_coverage.value,
                    }

    case_result = CaseResult(
        case=case,
        outcome=normalized_outcome,
        expected_outcome_match=expected_match,
        candidate_observation=provider_obs,
        final_observation=final_obs,
        candidate_metrics=candidate_metrics,
        final_metrics=final_metrics,
        quality_metric_availability=availability,
        penalty_eligibility=penalty_eligibility,
        provider_security=provider_security,
        final_security=final_security,
        judgment_diagnostics=judgment,
        diagnostic_expectation_met=None,
    )
    return replace(case_result, diagnostic_expectation_met=_diagnostic_detected(case_result))


def run_evaluation(
    dataset_dir: str | Path,
    config: RunConfig,
    *,
    source: CandidateSource | None = None,
    expected_dataset_fingerprint: str | None = EXPECTED_DATASET_FINGERPRINT,
) -> RunResult:
    started_clock = time.perf_counter()
    started_at = datetime.now(UTC).isoformat().replace("+00:00", "Z")
    dataset = load_dataset(dataset_dir)
    validation = validate_dataset(dataset)
    if (
        expected_dataset_fingerprint
        and validation.dataset_fingerprint != expected_dataset_fingerprint
    ):
        raise ValueError("dataset fingerprint differs from expected frozen dataset")
    indexes = index_dataset(dataset)
    cases = (
        plan_diagnostic_cases(dataset, indexes)
        if config.suite == "diagnostic"
        else plan_cases(dataset, config, indexes)
    )
    if config.source_profile == "scripted_edge_cases":
        active_source: CandidateSource = source or ScriptedEdgeCaseSource()
    else:
        active_source = source or SyntheticCandidateSource(indexes.qrels_by_query)
    results = tuple(_execute_case(case, active_source, config, indexes) for case in cases)
    if len(results) != len(cases) or len({item.case.case_id for item in results}) != len(results):
        raise RuntimeError("case result reconciliation failed")
    service_root = Path(__file__).resolve().parents[2]
    _source_files, source_fp = source_manifest(service_root)
    experiment_fp = experiment_fingerprint(
        dataset_id=validation.dataset_id,
        dataset_version=validation.dataset_version,
        dataset_schema_version=validation.schema_version,
        dataset_fingerprint=validation.dataset_fingerprint,
        config=config,
        cases=cases,
        source_fingerprint=source_fp,
    )
    finished_at = datetime.now(UTC).isoformat().replace("+00:00", "Z")
    elapsed = (time.perf_counter() - started_clock) * 1000
    if config.suite == "diagnostic":
        acceptance = (
            "diagnostic_detection_pass"
            if all(item.diagnostic_expectation_met for item in results)
            else "diagnostic_detection_failed"
        )
    elif config.source_profile in {"oracle_diagnostic", "poor_ranking_diagnostic"}:
        acceptance = "completed_qrels_driven_diagnostic"
    else:
        acceptance = (
            "clean_synthetic_pass"
            if all(
                item.expected_outcome_match and item.outcome.status != "INVALID_RESULT"
                for item in results
            )
            else "clean_synthetic_failed"
        )
    return RunResult(
        config=config,
        dataset_summary=validation,
        cases=cases,
        results=results,
        experiment_fingerprint=experiment_fp,
        source_fingerprint=source_fp,
        run_id=str(uuid.uuid4()),
        started_at=started_at,
        finished_at=finished_at,
        elapsed_ms=elapsed,
        run_execution_status="complete",
        evaluation_acceptance_status=acceptance,
    )
