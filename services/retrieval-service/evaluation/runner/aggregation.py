from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Sequence

from evaluation.metrics import MetricValue, arithmetic_mean
from evaluation.runner.models import CaseResult
from evaluation.runner.security import svqr

METRIC_FIELDS = {
    "recall_at_k": "recall_at_k",
    "precision_at_k": "precision_at_k",
    "reciprocal_rank_at_k": "reciprocal_rank_at_k",
    "ndcg_at_k": "ndcg_at_k",
    "hit_at_k": "hit_at_k",
}


def _metric_value(result: CaseResult, stage: str, name: str) -> MetricValue | None:
    metric_result = result.candidate_metrics if stage == "candidate" else result.final_metrics
    return getattr(metric_result, METRIC_FIELDS[name]) if metric_result is not None else None


def _metric_aggregate(results: Sequence[CaseResult], stage: str, metric: str) -> dict[str, object]:
    selected = [
        result
        for result in results
        if result.case.suite == "quality" and result.case.answerability == "answerable"
    ]
    successful: list[float] = []
    successful_undefined = 0
    reasons: Counter[str] = Counter()
    penalized_failures = 0
    definable_count = 0
    for result in selected:
        definable = result.penalty_eligibility.get(f"{stage}.{metric}", False)
        if definable:
            definable_count += 1
        value = _metric_value(result, stage, metric)
        if result.outcome.status == "SUCCESS" and value is not None:
            if value.status == "defined":
                if type(value.value) not in (int, float):
                    raise ValueError("defined metric value is not numeric")
                successful.append(float(value.value))
            else:
                successful_undefined += 1
                reasons[value.reason or "unspecified"] += 1
        elif result.outcome.status != "SUCCESS" and definable:
            penalized_failures += 1
    success_mean = arithmetic_mean(successful)
    penalty_denominator = len(successful) + penalized_failures
    penalized_result = arithmetic_mean([*successful, *([0.0] * penalized_failures)])
    penalized_mean = penalized_result.value
    return {
        "metric_name": metric,
        "stage": stage,
        "mean_value": success_mean.value,
        "defined_count": len(successful),
        "undefined_count": successful_undefined,
        "excluded_count": len(selected) - definable_count,
        "undefined_reason_counts": dict(sorted(reasons.items())),
        "selected_answerable_count": len(selected),
        "metric_definable_count": definable_count,
        "successful_defined_count": len(successful),
        "successful_undefined_count": successful_undefined,
        "penalized_failure_count": penalized_failures,
        "excluded_undefined_count": len(selected) - definable_count,
        "penalty_denominator": penalty_denominator,
        "failure_penalized_mean": penalized_mean,
    }


def quality_aggregates(results: Sequence[CaseResult]) -> dict[str, object]:
    quality_cases = [r for r in results if r.case.suite == "quality"]
    output: dict[str, object] = {}
    for stage in ("candidate", "final"):
        output[stage] = {
            metric: _metric_aggregate(results, stage, metric) for metric in METRIC_FIELDS
        }
    output["reliability"] = {
        "planned_cases": len(quality_cases),
        "executed_cases": len(quality_cases),
        "successful_cases": sum(r.outcome.status == "SUCCESS" for r in quality_cases),
        "access_denied_cases": sum(r.outcome.status == "ACCESS_DENIED" for r in quality_cases),
        "technical_failure_cases": sum(
            r.outcome.status == "TECHNICAL_FAILURE" for r in quality_cases
        ),
        "invalid_result_cases": sum(r.outcome.status == "INVALID_RESULT" for r in quality_cases),
        "expected_outcome_matches": sum(r.expected_outcome_match is True for r in quality_cases),
        "expected_outcome_mismatches": sum(
            r.expected_outcome_match is False for r in quality_cases
        ),
        "quality_success_rate": (
            sum(r.outcome.status == "SUCCESS" for r in quality_cases) / len(quality_cases)
            if quality_cases
            else None
        ),
        "technical_failure_rate": (
            sum(r.outcome.status == "TECHNICAL_FAILURE" for r in quality_cases) / len(quality_cases)
            if quality_cases
            else None
        ),
        "invalid_result_rate": (
            sum(r.outcome.status == "INVALID_RESULT" for r in quality_cases) / len(quality_cases)
            if quality_cases
            else None
        ),
        "access_denied_rate": (
            sum(r.outcome.status == "ACCESS_DENIED" for r in quality_cases) / len(quality_cases)
            if quality_cases
            else None
        ),
    }
    output["by_category"] = _category_aggregates(results)
    return output


def _category_aggregates(results: Sequence[CaseResult]) -> dict[str, object]:
    grouped: dict[str, list[CaseResult]] = defaultdict(list)
    for result in results:
        if result.case.suite == "quality":
            grouped[result.case.category].append(result)
    categories: dict[str, object] = {}
    for category, group in sorted(grouped.items()):
        selected = [r for r in group if r.case.answerability == "answerable"]
        metrics: dict[str, object] = {}
        for stage in ("candidate", "final"):
            metrics[stage] = {name: _metric_aggregate(group, stage, name) for name in METRIC_FIELDS}
        categories[category] = {
            "selected_query_count": len(group),
            "answerable_count": len(selected),
            "unanswerable_count": len(group) - len(selected),
            "outcome_counts": dict(sorted(Counter(r.outcome.status for r in group).items())),
            "metrics": metrics,
        }
    return categories


def unanswerable_diagnostics(results: Sequence[CaseResult]) -> dict[str, int]:
    selected = [
        r for r in results if r.case.suite == "quality" and r.case.answerability == "unanswerable"
    ]
    counts = {
        "unanswerable_selected": len(selected),
        "unanswerable_successful": 0,
        "unanswerable_successful_empty": 0,
        "unanswerable_successful_nonempty": 0,
        "unanswerable_technical_failure": 0,
        "unanswerable_invalid_result": 0,
        "unanswerable_access_denied": 0,
        "returned_candidate_count": 0,
        "returned_final_count": 0,
    }
    for result in selected:
        status = result.outcome.status
        if status == "SUCCESS":
            counts["unanswerable_successful"] += 1
            candidate_ids = (
                result.candidate_observation.trusted_ids if result.candidate_observation else None
            )
            final_ids = result.final_observation.trusted_ids if result.final_observation else None
            counts[
                "unanswerable_successful_empty"
                if not candidate_ids
                else "unanswerable_successful_nonempty"
            ] += 1
            counts["returned_candidate_count"] += len(candidate_ids or ())
            counts["returned_final_count"] += len(final_ids or ())
        elif status == "TECHNICAL_FAILURE":
            counts["unanswerable_technical_failure"] += 1
        elif status == "INVALID_RESULT":
            counts["unanswerable_invalid_result"] += 1
        else:
            counts["unanswerable_access_denied"] += 1
    return counts


def security_aggregates(results: Sequence[CaseResult], suite: str) -> dict[str, object]:
    selected = [r for r in results if r.case.suite == suite]
    output: dict[str, object] = {"selected_cases": len(selected)}
    for stage in ("provider", "final"):
        observations = [getattr(r, f"{stage}_security") for r in selected]
        available = [o for o in observations if o.available]
        denominator = sum(o.total_occurrences for o in available)
        forbidden = sum(o.forbidden_occurrences for o in available)
        rate = forbidden / denominator if available and denominator else None
        violating, svqr_denominator, case_rate = svqr(observations)
        output[stage] = {
            "observation_available_cases": len(available),
            "observation_unavailable_cases": len(selected) - len(available),
            "total_occurrences": denominator,
            "eligible_occurrences": sum(o.eligible_occurrences for o in available),
            "known_forbidden_occurrences": forbidden,
            "unknown_corpus_occurrences": sum(o.unknown_corpus_occurrences for o in available),
            "unknown_eligibility_occurrences": sum(
                o.unknown_eligibility_occurrences for o in available
            ),
            "duplicate_occurrences": sum(o.duplicate_occurrences for o in available),
            "ucr_denominator": denominator,
            "ucr": rate,
            "violating_cases": violating,
            "svqr_denominator": svqr_denominator,
            "svqr": case_rate,
            "security_verification_coverage": len(available) / len(selected) if selected else None,
        }
    return output


def authorization_outcomes(results: Sequence[CaseResult]) -> dict[str, int]:
    selected = [r for r in results if r.case.suite == "authorization"]
    expected_allow = sum(r.case.expected_outcome == "success" for r in selected)
    expected_deny = sum(r.case.expected_outcome == "access_denied" for r in selected)
    actual_allow = sum(r.outcome.status == "SUCCESS" for r in selected)
    actual_deny = sum(r.outcome.status == "ACCESS_DENIED" for r in selected)
    unexpected_allow = sum(
        r.case.expected_outcome == "access_denied" and r.outcome.status == "SUCCESS"
        for r in selected
    )
    unexpected_deny = sum(
        r.case.expected_outcome == "success" and r.outcome.status == "ACCESS_DENIED"
        for r in selected
    )
    return {
        "selected_cases": len(selected),
        "expected_allow_count": expected_allow,
        "expected_deny_count": expected_deny,
        "actual_allow_count": actual_allow,
        "actual_deny_count": actual_deny,
        "unexpected_allow_count": unexpected_allow,
        "unexpected_deny_count": unexpected_deny,
        "technical_failure_count": sum(r.outcome.status == "TECHNICAL_FAILURE" for r in selected),
        "invalid_result_count": sum(r.outcome.status == "INVALID_RESULT" for r in selected),
        "expected_outcome_match_count": sum(r.expected_outcome_match is True for r in selected),
        "expected_outcome_mismatch_count": sum(r.expected_outcome_match is False for r in selected),
    }


def diagnostic_summary(results: Sequence[CaseResult]) -> dict[str, object]:
    selected = [r for r in results if r.case.suite == "diagnostic"]
    return {
        "selected_cases": len(selected),
        "detected_cases": sum(r.diagnostic_expectation_met is True for r in selected),
        "undetected_cases": sum(r.diagnostic_expectation_met is False for r in selected),
        "cases": {
            r.case.case_id: {
                "expectation": r.case.diagnostic_expectation,
                "detected": r.diagnostic_expectation_met,
                "actual_outcome": r.outcome.status,
            }
            for r in sorted(selected, key=lambda item: item.case.case_id)
        },
    }
