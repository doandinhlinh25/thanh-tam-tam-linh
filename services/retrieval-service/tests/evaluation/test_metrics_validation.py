from __future__ import annotations

import math

import pytest

from evaluation.metrics import MetricErrorCode, MetricInput, MetricInputError, evaluate_ranking

BASE = {
    "query_id": "q",
    "known_corpus_ids": ("A", "B", "X"),
    "eligible_corpus_ids": ("A", "B"),
    "eligibility_complete": True,
    "relevance_judgments": {"A": 3, "B": 0, "X": 3},
    "ranking": ("A",),
    "cutoff": 1,
}


def evaluate_error(**changes: object) -> MetricErrorCode:
    values = {**BASE, **changes}
    with pytest.raises(MetricInputError) as caught:
        evaluate_ranking(MetricInput(**values))
    assert str(caught.value) == caught.value.code.value
    return caught.value.code


@pytest.mark.parametrize("cutoff", [0, -1, True, False, 1.0, "1", None, math.nan, math.inf])
def test_cutoff_requires_strict_positive_integer(cutoff: object):
    assert evaluate_error(cutoff=cutoff) is MetricErrorCode.INVALID_CUTOFF


@pytest.mark.parametrize("grade", [-1, 4, True, False, 1.0, "1", None, math.nan, math.inf])
def test_relevance_grade_requires_strict_integer_between_zero_and_three(grade: object):
    assert (
        evaluate_error(relevance_judgments={"A": grade}) is MetricErrorCode.INVALID_RELEVANCE_GRADE
    )


@pytest.mark.parametrize("query_id", [None, "", "  ", 3])
def test_query_identity_must_be_nonblank_string(query_id: object):
    assert evaluate_error(query_id=query_id) is MetricErrorCode.INVALID_IDENTIFIER


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("known_corpus_ids", ("A", "A")),
        ("eligible_corpus_ids", ("A", "A")),
        ("eligible_corpus_ids", ("unknown",)),
    ],
)
def test_invalid_eligibility_partitions_are_rejected(field: str, value: object):
    assert evaluate_error(**{field: value}) is MetricErrorCode.INVALID_ELIGIBILITY


@pytest.mark.parametrize("value", [False, None, "unknown", 1])
def test_incomplete_or_nonboolean_eligibility_is_rejected(value: object):
    code = evaluate_error(eligibility_complete=value)
    assert code is (
        MetricErrorCode.UNKNOWN_ELIGIBILITY
        if value is False
        else MetricErrorCode.INVALID_ELIGIBILITY
    )


@pytest.mark.parametrize("value", [None, "A", {"A"}, 1])
def test_ranking_must_be_an_ordered_sequence(value: object):
    assert evaluate_error(ranking=value) is MetricErrorCode.INVALID_RANKING


@pytest.mark.parametrize("ranking", [("",), ("  ",), (None,), (1,)])
def test_ranking_identifiers_must_be_nonblank_uncoerced_strings(ranking: object):
    expected = MetricErrorCode.INVALID_IDENTIFIER
    assert evaluate_error(ranking=ranking) is expected


@pytest.mark.parametrize("ranking", [("missing",), ("A", "missing")])
def test_unknown_ranking_ids_are_rejected_even_outside_cutoff(ranking: tuple[str, ...]):
    assert evaluate_error(ranking=ranking, cutoff=1) is MetricErrorCode.UNKNOWN_CORPUS_ID


@pytest.mark.parametrize("ranking", [("X",), ("A", "X")])
def test_unauthorized_ids_are_rejected_even_outside_cutoff(ranking: tuple[str, ...]):
    assert evaluate_error(ranking=ranking, cutoff=1) is MetricErrorCode.UNAUTHORIZED_RESULT


@pytest.mark.parametrize("ranking", [("A", "A"), ("A", "B", "B")])
def test_duplicate_ids_are_rejected_even_outside_cutoff(ranking: tuple[str, ...]):
    assert evaluate_error(ranking=ranking, cutoff=1) is MetricErrorCode.DUPLICATE_RESULT_ID


def test_unauthorized_precedence_is_not_hidden_by_duplicate():
    assert evaluate_error(ranking=("X", "X"), cutoff=1) is MetricErrorCode.UNAUTHORIZED_RESULT


@pytest.mark.parametrize("judgments", [{"missing": 1}, {None: 1}, {"A": True}, {"A": 1.0}])
def test_judgment_ids_and_grades_are_strictly_validated(judgments: object):
    expected = (
        MetricErrorCode.UNKNOWN_JUDGMENT_ID
        if isinstance(judgments, dict) and "missing" in judgments
        else MetricErrorCode.INVALID_IDENTIFIER
        if isinstance(judgments, dict) and None in judgments
        else MetricErrorCode.INVALID_RELEVANCE_GRADE
    )
    assert evaluate_error(relevance_judgments=judgments) is expected


def test_non_mapping_judgments_are_rejected():
    assert evaluate_error(relevance_judgments=[("A", 3)]) is MetricErrorCode.INVALID_RELEVANCE_GRADE


def test_unknown_and_ineligible_judgments_are_allowed_if_known():
    result = evaluate_ranking(
        MetricInput(
            query_id="q",
            known_corpus_ids=("A", "X"),
            eligible_corpus_ids=("A",),
            eligibility_complete=True,
            relevance_judgments={"X": 3},
            ranking=("A",),
            cutoff=2,
        )
    )
    assert result.diagnostics.known_relevant_count == 0
    assert result.ndcg_at_k.value is None


def test_unexpected_input_type_is_rejected_without_coercion():
    assert evaluate_error(ranking={"A": 1}) is MetricErrorCode.INVALID_RANKING
