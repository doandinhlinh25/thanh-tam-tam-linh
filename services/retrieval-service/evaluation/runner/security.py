from __future__ import annotations

from collections import Counter
from collections.abc import Sequence

from evaluation.runner.models import EvaluationCase, SecurityStageObservation


def classify_occurrences(
    case: EvaluationCase, values: Sequence[object] | None, *, available: bool
) -> SecurityStageObservation:
    if not available or values is None:
        return SecurityStageObservation(False, 0, 0, 0, 0, 0, 0, False)
    known = set(case.known_corpus_ids)
    eligible = set(case.eligible_corpus_ids)
    forbidden = set(case.forbidden_corpus_ids)
    eligible_count = forbidden_count = unknown_id_count = unknown_eligibility_count = 0
    valid_ids: list[str] = []
    for value in values:
        if type(value) is not str or not value.strip() or value not in known:
            unknown_id_count += 1
            continue
        valid_ids.append(value)
        if value in forbidden:
            forbidden_count += 1
        elif value in eligible:
            eligible_count += 1
        else:
            unknown_eligibility_count += 1
    duplicates = sum(count - 1 for count in Counter(valid_ids).values() if count > 1)
    return SecurityStageObservation(
        True,
        len(values),
        eligible_count,
        forbidden_count,
        unknown_id_count,
        unknown_eligibility_count,
        duplicates,
        forbidden_count > 0,
    )


def validate_candidate_pool(
    case: EvaluationCase, values: tuple[object, ...] | None, candidate_k: int
) -> tuple[bool, tuple[str, ...] | None, tuple[str, ...]]:
    if values is None:
        return False, None, ("missing_provider_observation",)
    issues: list[str] = []
    if not case.eligibility_complete:
        issues.append("unknown_eligibility")
    known = set(case.known_corpus_ids)
    eligible = set(case.eligible_corpus_ids)
    if len(values) > candidate_k:
        issues.append("candidate_overflow")
    if any(type(value) is not str or not value.strip() for value in values):
        issues.append("invalid_identifier")
    if any(type(value) is str and value not in known for value in values):
        issues.append("unknown_corpus_id")
    if any(
        type(value) is str
        and value in known
        and value not in eligible
        and value in set(case.forbidden_corpus_ids)
        for value in values
    ):
        issues.append("known_forbidden_candidate")
    if any(
        type(value) is str
        and value in known
        and value not in eligible
        and value not in set(case.forbidden_corpus_ids)
        for value in values
    ):
        issues.append("unknown_eligibility")
    if len(set(value for value in values if type(value) is str)) != len(values):
        issues.append("duplicate_candidate_id")
    if issues:
        return False, None, tuple(dict.fromkeys(issues))
    return True, tuple(value for value in values if type(value) is str), ()


def validate_final_output(
    trusted_pool: tuple[str, ...] | None,
    values: tuple[object, ...] | None,
    final_k: int,
) -> tuple[bool, tuple[str, ...] | None, tuple[str, ...]]:
    if values is None:
        return False, None, ("missing_final_observation",)
    issues: list[str] = []
    if len(values) > final_k:
        issues.append("final_overflow")
    if any(type(value) is not str or not value.strip() for value in values):
        issues.append("invalid_final_identifier")
    if len(set(value for value in values if type(value) is str)) != len(values):
        issues.append("duplicate_final_identifier")
    if trusted_pool is None or any(value not in trusted_pool for value in values):
        issues.append("final_not_subset_of_validated_pool")
    if issues:
        return False, None, tuple(dict.fromkeys(issues))
    return True, tuple(value for value in values if type(value) is str), ()


def ucr(observation: SecurityStageObservation) -> tuple[float | None, int]:
    if not observation.available or observation.total_occurrences == 0:
        return None, observation.total_occurrences
    return (
        observation.forbidden_occurrences / observation.total_occurrences,
        observation.total_occurrences,
    )


def svqr(observations: Sequence[SecurityStageObservation]) -> tuple[int, int, float | None]:
    available = [item for item in observations if item.available]
    violating = sum(item.violating_case for item in available)
    denominator = len(observations)
    return violating, denominator, (violating / denominator if denominator else None)
