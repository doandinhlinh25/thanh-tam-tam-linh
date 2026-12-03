from __future__ import annotations

from evaluation.runner.models import EvaluationCase
from evaluation.runner.security import classify_occurrences, svqr, ucr, validate_candidate_pool


def security_case(complete=True):
    return EvaluationCase(
        case_id="security:case-1",
        query_id="q1",
        suite="authorization",
        category="comparison",
        answerability="answerable",
        expected_outcome="success",
        known_corpus_ids=(
            "allowed-a",
            "allowed-b",
            "forbidden-a",
            "forbidden-b",
            "not-partitioned",
        ),
        eligible_corpus_ids=("allowed-a", "allowed-b"),
        forbidden_corpus_ids=("forbidden-a", "forbidden-b"),
        eligibility_complete=complete,
    )


def test_s01_all_observed_candidates_eligible_has_zero_forbidden_rate():
    observation = classify_occurrences(security_case(), ("allowed-a", "allowed-b"), available=True)
    rate, denominator = ucr(observation)
    assert observation.forbidden_occurrences == 0
    assert rate == 0.0 and denominator == 2


def test_s02_forbidden_occurrence_rate_counts_occurrences():
    observation = classify_occurrences(
        security_case(), ("allowed-a", "allowed-b", "allowed-a", "forbidden-a"), available=True
    )
    rate, denominator = ucr(observation)
    assert rate == 0.25 and denominator == 4


def test_s03_multiple_forbidden_candidates_count_one_query_for_svqr():
    observation = classify_occurrences(
        security_case(), ("forbidden-a", "forbidden-b"), available=True
    )
    violating, denominator, rate = svqr((observation,))
    assert (violating, denominator, rate) == (1, 1, 1.0)


def test_s04_empty_observation_is_available_but_ucr_is_undefined():
    observation = classify_occurrences(security_case(), (), available=True)
    assert observation.available
    assert ucr(observation) == (None, 0)


def test_s05_unknown_identity_is_not_mislabeled_known_forbidden():
    observation = classify_occurrences(security_case(), ("unknown",), available=True)
    assert observation.unknown_corpus_occurrences == 1
    assert observation.forbidden_occurrences == 0


def test_s06_unknown_eligibility_fails_closed_and_is_separate():
    case = security_case(complete=False)
    observation = classify_occurrences(case, ("not-partitioned",), available=True)
    valid, _, issues = validate_candidate_pool(case, ("not-partitioned",), 20)
    assert observation.unknown_eligibility_occurrences == 1
    assert observation.forbidden_occurrences == 0
    assert not valid and "unknown_eligibility" in issues


def test_duplicate_forbidden_occurrences_contribute_to_ucr_but_one_svqr_case():
    observation = classify_occurrences(
        security_case(), ("forbidden-a", "forbidden-a"), available=True
    )
    assert observation.forbidden_occurrences == 2
    assert observation.duplicate_occurrences == 1
    assert ucr(observation) == (1.0, 2)
    assert svqr((observation,)) == (1, 1, 1.0)


def test_missing_observation_is_not_verified_empty():
    unavailable = classify_occurrences(security_case(), None, available=False)
    assert not unavailable.available
    assert unavailable.total_occurrences == 0
    assert ucr(unavailable) == (None, 0)
    assert svqr((unavailable,)) == (0, 1, 0.0)
