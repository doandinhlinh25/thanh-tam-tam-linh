from __future__ import annotations

import itertools
import math

import pytest

from evaluation.metrics import MetricInput, evaluate_ranking

IDS = ("A", "B", "C", "D")
GRADES = {"A": 3, "B": 2, "C": 1, "D": 0}


def evaluate(ranking: tuple[str, ...], cutoff: int):
    return evaluate_ranking(MetricInput("invariant-q", IDS, IDS, True, GRADES, ranking, cutoff))


RANKINGS = tuple(itertools.permutations(IDS))
CASES = tuple((ranking, cutoff) for ranking in RANKINGS for cutoff in range(1, 5))


@pytest.mark.parametrize(("ranking", "cutoff"), CASES)
def test_exhaustive_24_rankings_by_4_cutoffs_obey_ranges(ranking, cutoff):
    result = evaluate(ranking, cutoff)
    diagnostics = result.diagnostics
    for metric in (
        result.recall_at_k,
        result.precision_at_k,
        result.reciprocal_rank_at_k,
        result.ndcg_at_k,
    ):
        if metric.status == "defined":
            assert metric.value is not None
            assert -1e-12 <= metric.value <= 1 + 1e-12
    assert result.hit_at_k.value in (0, 1)
    assert 0 <= diagnostics.relevant_returned_count <= diagnostics.evaluated_count
    assert 0 <= diagnostics.judged_returned_count <= diagnostics.evaluated_count
    assert 0 <= diagnostics.unjudged_returned_count <= diagnostics.evaluated_count
    assert (
        diagnostics.judged_returned_count + diagnostics.unjudged_returned_count
        == diagnostics.evaluated_count
    )
    assert diagnostics.evaluated_count <= diagnostics.returned_count
    assert diagnostics.evaluated_count <= cutoff
    assert diagnostics.relevant_returned_count <= diagnostics.known_relevant_count
    assert math.isfinite(diagnostics.dcg)
    assert math.isfinite(diagnostics.idcg)


def test_recall_rr_hit_dcg_and_idcg_are_monotonic_in_k():
    ranking = ("D", "C", "B", "A")
    results = [evaluate(ranking, cutoff) for cutoff in range(1, 5)]
    for attr in ("recall_at_k", "reciprocal_rank_at_k", "hit_at_k"):
        values = [getattr(result, attr).value for result in results]
        assert values == sorted(values)
    assert [result.diagnostics.dcg for result in results] == sorted(
        result.diagnostics.dcg for result in results
    )
    assert [result.diagnostics.idcg for result in results] == sorted(
        result.diagnostics.idcg for result in results
    )


def test_precision_and_ndcg_are_not_asserted_monotonic():
    precision = [
        evaluate(("A", "D", "B", "C"), cutoff).precision_at_k.value for cutoff in range(1, 5)
    ]
    ndcg = [evaluate(("A", "D", "B", "C"), cutoff).ndcg_at_k.value for cutoff in range(1, 5)]
    assert precision[0] > precision[1]
    assert ndcg[0] > ndcg[1]


def test_very_large_cutoff_uses_actual_input_sizes_without_changing_denominator():
    cutoff = 10**100
    result = evaluate(("A", "B"), cutoff)
    assert result.diagnostics.evaluated_count == 2
    assert result.diagnostics.returned_count == 2
    assert result.precision_at_k.value == 2 / cutoff
    assert result.recall_at_k.value == 1.0


def test_reordering_same_topk_preserves_set_metrics_but_can_change_rank_metrics():
    first = evaluate(("A", "D", "B", "C"), 2)
    second = evaluate(("D", "A", "B", "C"), 2)
    assert first.recall_at_k == second.recall_at_k
    assert first.precision_at_k == second.precision_at_k
    assert first.hit_at_k == second.hit_at_k
    assert first.reciprocal_rank_at_k != second.reciprocal_rank_at_k
    assert first.ndcg_at_k != second.ndcg_at_k


@pytest.mark.parametrize("grades", [(3, 0), (2, 1), (1, 0), (0, 0), (2, 2)])
def test_adjacent_swap_of_higher_grade_forward_never_reduces_dcg_or_ndcg(grades):
    judgments = {"A": grades[0], "B": grades[1]}
    low_first = evaluate_with_two_grades(("B", "A"), judgments)
    high_first = evaluate_with_two_grades(("A", "B"), judgments)
    assert high_first.diagnostics.dcg >= low_first.diagnostics.dcg
    if low_first.ndcg_at_k.status == "defined":
        assert high_first.ndcg_at_k.value >= low_first.ndcg_at_k.value


def evaluate_with_two_grades(ranking: tuple[str, ...], judgments: dict[str, int]):
    return evaluate_ranking(
        MetricInput("swap-q", ("A", "B"), ("A", "B"), True, judgments, ranking, 2)
    )


def test_consistent_id_renaming_and_judgment_order_do_not_change_metrics():
    base = evaluate_ranking(MetricInput("q", IDS, IDS, True, GRADES, ("D", "C", "B", "A"), 4))
    renamed_judgments = {f"id-{key}": value for key, value in reversed(tuple(GRADES.items()))}
    renamed = evaluate_ranking(
        MetricInput(
            "q2",
            tuple(f"id-{key}" for key in reversed(IDS)),
            tuple(f"id-{key}" for key in IDS),
            True,
            renamed_judgments,
            ("id-D", "id-C", "id-B", "id-A"),
            4,
        )
    )
    assert (
        base.recall_at_k.value,
        base.precision_at_k.value,
        base.reciprocal_rank_at_k.value,
        base.ndcg_at_k.value,
        base.hit_at_k.value,
        base.diagnostics.dcg,
        base.diagnostics.idcg,
    ) == (
        renamed.recall_at_k.value,
        renamed.precision_at_k.value,
        renamed.reciprocal_rank_at_k.value,
        renamed.ndcg_at_k.value,
        renamed.hit_at_k.value,
        renamed.diagnostics.dcg,
        renamed.diagnostics.idcg,
    )


def test_relevance_order_and_eligibility_input_order_are_irrelevant():
    first = evaluate_ranking(MetricInput("q", IDS, IDS, True, GRADES, IDS, 3))
    second = evaluate_ranking(
        MetricInput(
            "q",
            tuple(reversed(IDS)),
            tuple(reversed(IDS)),
            True,
            dict(reversed(tuple(GRADES.items()))),
            IDS,
            3,
        )
    )
    assert first == second
