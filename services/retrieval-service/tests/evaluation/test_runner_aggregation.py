from __future__ import annotations

from types import SimpleNamespace

from evaluation.metrics import MetricInput, MetricValue, evaluate_ranking
from evaluation.runner.aggregation import quality_aggregates
from evaluation.runner.models import (
    CandidateOutcome,
    CaseResult,
    EvaluationCase,
    SecurityStageObservation,
)


def make_result(
    name,
    *,
    status="SUCCESS",
    value=0.0,
    defined=True,
    answerability="answerable",
    suite="quality",
    penalty=True,
    expected="success",
):
    case = EvaluationCase(
        case_id=name,
        query_id=name,
        suite=suite,
        category="definition_factual",
        answerability=answerability,
        expected_outcome=expected,
        known_corpus_ids=("a",),
        eligible_corpus_ids=("a",),
        forbidden_corpus_ids=(),
        eligibility_complete=True,
    )
    metric_value = MetricValue(
        value=value if defined else None,
        status="defined" if defined else "undefined",
        reason=None if defined else "zero_ideal_dcg",
    )
    metric = SimpleNamespace(
        recall_at_k=metric_value,
        precision_at_k=metric_value,
        reciprocal_rank_at_k=metric_value,
        ndcg_at_k=metric_value,
        hit_at_k=metric_value,
    )
    observation = SecurityStageObservation(True, 1, 1, 0, 0, 0, 0, False)
    return CaseResult(
        case=case,
        outcome=CandidateOutcome(
            status,
            status == "SUCCESS",
            ("a",) if status == "SUCCESS" else None,
            status == "SUCCESS",
            ("a",) if status == "SUCCESS" else None,
        ),
        expected_outcome_match=status == expected.upper(),
        candidate_observation=None,
        final_observation=None,
        candidate_metrics=metric if status == "SUCCESS" else None,
        final_metrics=metric if status == "SUCCESS" else None,
        quality_metric_availability={},
        penalty_eligibility={
            f"{stage}.{metric_name}": penalty
            for stage in ("candidate", "final")
            for metric_name in (
                "recall_at_k",
                "precision_at_k",
                "reciprocal_rank_at_k",
                "ndcg_at_k",
                "hit_at_k",
            )
        },
        provider_security=observation,
        final_security=observation,
        judgment_diagnostics={},
        diagnostic_expectation_met=None,
    )


def _metric(report, stage="candidate", name="recall_at_k"):
    return report[stage][name]


def test_g01_macro_mean_of_two_defined_successes_is_point_seven_five():
    result = quality_aggregates([make_result("a", value=0.5), make_result("b", value=1.0)])
    assert _metric(result)["mean_value"] == 0.75
    assert _metric(result)["defined_count"] == 2


def test_g02_failure_penalty_uses_same_definable_population():
    result = quality_aggregates(
        [
            make_result("success", value=0.8),
            make_result("timeout", status="TECHNICAL_FAILURE"),
        ]
    )
    metric = _metric(result)
    assert metric["mean_value"] == 0.8
    assert metric["failure_penalized_mean"] == 0.4
    assert metric["successful_defined_count"] == 1
    assert metric["penalized_failure_count"] == 1
    assert metric["penalty_denominator"] == 2


def test_g03_all_failures_leave_success_mean_undefined_and_penalized_zero():
    result = quality_aggregates(
        [
            make_result("timeout-a", status="TECHNICAL_FAILURE"),
            make_result("invalid-b", status="INVALID_RESULT"),
        ]
    )
    metric = _metric(result)
    assert metric["mean_value"] is None
    assert metric["failure_penalized_mean"] == 0.0
    assert metric["penalty_denominator"] == 2


def test_g04_undefined_metric_is_not_added_to_penalty_denominator():
    result = quality_aggregates(
        [
            make_result("undefined", defined=False, penalty=False, value=None),
            make_result("failed-undefined", status="TECHNICAL_FAILURE", penalty=False),
        ]
    )
    metric = _metric(result)
    assert metric["mean_value"] is None
    assert metric["failure_penalized_mean"] is None
    assert metric["excluded_undefined_count"] == 2
    assert metric["penalty_denominator"] == 0


def test_g05_empty_success_zero_value_is_a_valid_quality_observation():
    result = quality_aggregates([make_result("empty-success", value=0.0)])
    assert _metric(result)["mean_value"] == 0.0
    assert _metric(result)["defined_count"] == 1


def test_g07_grade_one_only_has_undefined_binary_recall_but_defined_ndcg():
    result = evaluate_ranking(
        MetricInput(
            query_id="grade-one",
            known_corpus_ids=("marginal",),
            eligible_corpus_ids=("marginal",),
            eligibility_complete=True,
            relevance_judgments={"marginal": 1},
            ranking=(),
            cutoff=2,
        )
    )
    assert result.recall_at_k.status == "undefined"
    assert result.recall_at_k.reason == "no_known_relevant_items"
    assert result.ndcg_at_k.status == "defined"
    assert result.ndcg_at_k.value == 0.0


def test_g06_unanswerable_and_g09_authorization_denial_do_not_enter_quality_mean():
    result = quality_aggregates(
        [
            make_result("unanswerable", answerability="unanswerable", value=1.0),
            make_result(
                "expected-deny",
                suite="authorization",
                status="ACCESS_DENIED",
                expected="access_denied",
            ),
        ]
    )
    metric = _metric(result)
    assert metric["selected_answerable_count"] == 0
    assert metric["mean_value"] is None
    assert metric["penalty_denominator"] == 0


def test_g10_unexpected_denial_is_penalized_for_definable_answerable_case():
    result = quality_aggregates(
        [
            make_result("unexpected-deny", status="ACCESS_DENIED", expected="success"),
        ]
    )
    metric = _metric(result)
    assert metric["mean_value"] is None
    assert metric["penalized_failure_count"] == 1
    assert metric["failure_penalized_mean"] == 0.0
