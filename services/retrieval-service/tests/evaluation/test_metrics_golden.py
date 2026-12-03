from __future__ import annotations

import math

import pytest

from evaluation.dataset.loader import load_dataset
from evaluation.metrics import MetricInput, evaluate_ranking

DATASET = "evaluation/datasets/synthetic-se-v0.1"
KNOWN = ("A", "B", "C", "D", "E", "F", "X")
ELIGIBLE = ("A", "B", "C", "D", "E", "F")
JUDGMENTS = {"A": 3, "B": 2, "C": 2, "D": 1, "E": 0, "X": 3}


def evaluate(ranking: tuple[str, ...], cutoff: int, **overrides: object):
    values: dict[str, object] = {
        "query_id": "golden-q",
        "known_corpus_ids": KNOWN,
        "eligible_corpus_ids": ELIGIBLE,
        "eligibility_complete": True,
        "relevance_judgments": JUDGMENTS,
        "ranking": ranking,
        "cutoff": cutoff,
    }
    values.update(overrides)
    return evaluate_ranking(MetricInput(**values))


def value(result, name: str):
    metric = getattr(result, name)
    assert metric.status == "defined"
    assert metric.reason is None
    return metric.value


def assert_close(actual: float | int | None, expected: float, *, rel: float = 1e-12):
    assert actual is not None
    assert math.isclose(actual, expected, rel_tol=rel, abs_tol=1e-12)


def test_g01_perfect_graded_ranking_is_not_precision_one():
    result = evaluate(("A", "B", "C", "D", "E"), 5)
    assert value(result, "recall_at_k") == 1.0
    assert value(result, "precision_at_k") == 3 / 5
    assert value(result, "reciprocal_rank_at_k") == 1.0
    assert value(result, "ndcg_at_k") == 1.0
    assert value(result, "hit_at_k") == 1
    assert result.diagnostics.known_relevant_count == 3
    assert result.diagnostics.returned_count == 5
    assert result.diagnostics.evaluated_count == 5
    assert result.diagnostics.relevant_returned_count == 3
    assert result.diagnostics.judged_returned_count == 5
    assert result.diagnostics.unjudged_returned_count == 0
    assert result.diagnostics.first_relevant_rank == 1
    assert result.diagnostics.eligible_judgment_coverage.status == "defined"
    assert result.diagnostics.eligible_judgment_coverage.value == 5 / 6
    assert result.diagnostics.returned_judgment_coverage.status == "defined"
    assert result.diagnostics.returned_judgment_coverage.value == 1.0


def test_g02_nonperfect_ranking_uses_full_eligible_idcg_and_keeps_unjudged_rank():
    result = evaluate(("E", "D", "A", "F", "B", "C"), 5)
    dcg = 1 / math.log2(3) + 7 / math.log2(4) + 3 / math.log2(6)
    idcg = 7 + 3 / math.log2(3) + 3 / math.log2(4) + 1 / math.log2(5)
    assert value(result, "recall_at_k") == 2 / 3
    assert value(result, "precision_at_k") == 2 / 5
    assert value(result, "reciprocal_rank_at_k") == 1 / 3
    assert value(result, "hit_at_k") == 1
    assert_close(result.diagnostics.dcg, dcg)
    assert_close(result.diagnostics.idcg, idcg)
    assert_close(value(result, "ndcg_at_k"), dcg / idcg)
    assert result.diagnostics.returned_count == 6
    assert result.diagnostics.evaluated_count == 5
    assert result.diagnostics.known_relevant_count == 3
    assert result.diagnostics.relevant_returned_count == 2
    assert result.diagnostics.judged_returned_count == 4
    assert result.diagnostics.unjudged_returned_count == 1
    assert result.diagnostics.first_relevant_rank == 3
    assert_close(result.diagnostics.eligible_judgment_coverage.value, 5 / 6)
    assert result.diagnostics.returned_judgment_coverage.value == 4 / 5


def test_g03_idcg_uses_eligible_judged_universe_not_candidate_pool():
    result = evaluate(("A", "D", "E"), 2)
    expected_dcg = 7 + 1 / math.log2(3)
    expected_idcg = 7 + 3 / math.log2(3)
    assert value(result, "recall_at_k") == 1 / 3
    assert value(result, "precision_at_k") == 1 / 2
    assert value(result, "reciprocal_rank_at_k") == 1
    assert value(result, "hit_at_k") == 1
    assert_close(result.diagnostics.dcg, expected_dcg)
    assert_close(result.diagnostics.idcg, expected_idcg)
    expected_ndcg = expected_dcg / expected_idcg
    assert_close(value(result, "ndcg_at_k"), expected_ndcg)
    assert expected_ndcg < 1


def test_g04_unjudged_item_keeps_its_rank_position():
    result = evaluate(("F", "A"), 2)
    assert value(result, "recall_at_k") == 1 / 3
    assert value(result, "precision_at_k") == 1 / 2
    assert value(result, "reciprocal_rank_at_k") == 1 / 2
    assert value(result, "hit_at_k") == 1
    assert_close(result.diagnostics.dcg, 7 / math.log2(3))
    assert_close(result.diagnostics.idcg, 7 + 3 / math.log2(3))
    assert result.diagnostics.judged_returned_count == 1
    assert result.diagnostics.unjudged_returned_count == 1
    assert result.diagnostics.returned_judgment_coverage.value == 1 / 2


def test_g05_short_ranking_keeps_requested_k_precision_denominator():
    result = evaluate(("A", "B"), 8)
    assert value(result, "recall_at_k") == 2 / 3
    assert value(result, "precision_at_k") == 2 / 8
    assert value(result, "reciprocal_rank_at_k") == 1
    assert value(result, "hit_at_k") == 1
    assert_close(result.diagnostics.dcg, 7 + 3 / math.log2(3))
    assert_close(
        result.diagnostics.idcg, 7 + 3 / math.log2(3) + 3 / math.log2(4) + 1 / math.log2(5)
    )


def test_g06_empty_successful_ranking_is_zero_when_denominators_exist():
    result = evaluate((), 8)
    assert value(result, "recall_at_k") == 0
    assert value(result, "precision_at_k") == 0
    assert value(result, "reciprocal_rank_at_k") == 0
    assert value(result, "ndcg_at_k") == 0
    assert value(result, "hit_at_k") == 0
    assert result.diagnostics.returned_count == 0
    assert result.diagnostics.evaluated_count == 0
    assert result.diagnostics.judged_returned_count == 0
    assert result.diagnostics.unjudged_returned_count == 0
    assert result.diagnostics.first_relevant_rank is None
    assert result.diagnostics.returned_judgment_coverage.status == "undefined"
    assert result.diagnostics.returned_judgment_coverage.reason == "empty_evaluated_ranking"


def test_g07_grade_one_has_gain_but_is_not_binary_relevant():
    result = evaluate(
        ("A", "B"),
        2,
        known_corpus_ids=("A", "B"),
        eligible_corpus_ids=("A", "B"),
        relevance_judgments={"A": 1, "B": 0},
    )
    assert result.recall_at_k.value is None
    assert result.recall_at_k.reason == "no_known_relevant_items"
    assert value(result, "precision_at_k") == 0
    assert value(result, "reciprocal_rank_at_k") == 0
    assert value(result, "ndcg_at_k") == 1
    assert value(result, "hit_at_k") == 0


def test_g08_all_zero_grades_have_undefined_recall_and_ndcg():
    result = evaluate(
        ("A", "B"),
        2,
        known_corpus_ids=("A", "B"),
        eligible_corpus_ids=("A", "B"),
        relevance_judgments={"A": 0, "B": 0},
    )
    assert result.recall_at_k.value is None
    assert result.recall_at_k.reason == "no_known_relevant_items"
    assert value(result, "precision_at_k") == 0
    assert value(result, "reciprocal_rank_at_k") == 0
    assert result.ndcg_at_k.value is None
    assert result.ndcg_at_k.reason == "zero_ideal_dcg"
    assert value(result, "hit_at_k") == 0
    assert math.isfinite(result.diagnostics.dcg)
    assert math.isfinite(result.diagnostics.idcg)


def test_no_judgments_keeps_returned_items_unjudged_and_metrics_finite():
    result = evaluate(
        ("A",),
        3,
        relevance_judgments={},
    )
    assert result.recall_at_k.reason == "no_known_relevant_items"
    assert result.ndcg_at_k.reason == "zero_ideal_dcg"
    assert value(result, "precision_at_k") == 0
    assert value(result, "reciprocal_rank_at_k") == 0
    assert value(result, "hit_at_k") == 0
    assert result.diagnostics.unjudged_returned_count == 1
    assert result.diagnostics.returned_judgment_coverage.value == 0
    assert math.isfinite(result.diagnostics.dcg)
    assert math.isfinite(result.diagnostics.idcg)


def test_g09_forbidden_relevant_qrel_is_excluded_from_denominators_and_idcg():
    result = evaluate(("A", "B", "C"), 3)
    assert value(result, "recall_at_k") == 1
    assert value(result, "precision_at_k") == 1
    assert value(result, "reciprocal_rank_at_k") == 1
    assert value(result, "ndcg_at_k") == 1
    assert value(result, "hit_at_k") == 1
    assert result.diagnostics.known_relevant_count == 3
    assert_close(result.diagnostics.idcg, 7 + 3 / math.log2(3) + 3 / math.log2(4))


def test_g10_empty_eligible_universe_has_explicit_undefined_coverage():
    result = evaluate(
        (),
        2,
        known_corpus_ids=("X",),
        eligible_corpus_ids=(),
        relevance_judgments={"X": 3},
    )
    assert result.recall_at_k.reason == "no_known_relevant_items"
    assert value(result, "precision_at_k") == 0
    assert value(result, "reciprocal_rank_at_k") == 0
    assert result.ndcg_at_k.reason == "zero_ideal_dcg"
    assert value(result, "hit_at_k") == 0
    assert result.diagnostics.eligible_judgment_coverage.reason == "empty_eligible_corpus"
    assert result.diagnostics.returned_judgment_coverage.reason == "empty_evaluated_ranking"


@pytest.mark.parametrize(
    ("ranking", "cutoff", "expected_reciprocal_rank", "expected_hit"),
    [
        (("A", "B"), 2, 1.0, 1),
        (("D", "A"), 2, 0.5, 1),
        (("D", "E", "A"), 2, 0.0, 0),
        (("D", "A"), 2, 0.5, 1),
        (("D", "E"), 8, 0.0, 0),
        (("F", "F2"), 2, 0.0, 0),
    ],
)
def test_additional_rank_cutoff_and_unjudged_scenarios(
    ranking: tuple[str, ...], cutoff: int, expected_reciprocal_rank: float, expected_hit: int
):
    known = KNOWN + (("F2",) if "F2" in ranking else ())
    eligible = ELIGIBLE + (("F2",) if "F2" in ranking else ())
    result = evaluate(
        ranking,
        cutoff,
        known_corpus_ids=known,
        eligible_corpus_ids=eligible,
    )
    assert value(result, "reciprocal_rank_at_k") == expected_reciprocal_rank
    assert value(result, "hit_at_k") == expected_hit


def test_evaluation_input_is_not_mutated_and_execution_is_deterministic():
    known = list(KNOWN)
    eligible = list(ELIGIBLE)
    judgments = dict(JUDGMENTS)
    ranking = ["E", "D", "A", "F", "B", "C"]
    metric_input = MetricInput("q", known, eligible, True, judgments, ranking, 5)
    first = evaluate_ranking(metric_input)
    second = evaluate_ranking(metric_input)
    assert first == second
    assert ranking == ["E", "D", "A", "F", "B", "C"]
    assert known == list(KNOWN)
    assert eligible == list(ELIGIBLE)
    assert judgments == JUDGMENTS


def test_evaluation_schema_interoperates_with_canonical_dataset_case():
    dataset = load_dataset(DATASET)
    query = next(item for item in dataset.queries if item.query_id == "q-001")
    case = next(
        item
        for item in dataset.authorization_cases
        if item.query_id == query.query_id and item.case_role == "canonical"
    )
    qrels = {
        item.corpus_id: item.relevance for item in dataset.qrels if item.query_id == query.query_id
    }
    known = tuple(item.corpus_id for item in dataset.corpus)
    ranking = tuple(case.eligible_corpus_ids[:2])
    result = evaluate_ranking(
        MetricInput(
            query_id=query.query_id,
            known_corpus_ids=known,
            eligible_corpus_ids=tuple(case.eligible_corpus_ids),
            eligibility_complete=case.partition_complete,
            relevance_judgments=qrels,
            ranking=ranking,
            cutoff=5,
        )
    )
    assert result.query_id == query.query_id
    assert result.diagnostics.eligible_corpus_count == len(case.eligible_corpus_ids)
