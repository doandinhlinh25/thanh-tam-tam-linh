from __future__ import annotations

from collections.abc import Mapping, Sequence
from enum import StrEnum
from types import MappingProxyType

from evaluation.metrics.models import MetricInput, _ValidatedInput


class MetricErrorCode(StrEnum):
    INVALID_INPUT = "INVALID_INPUT"
    INVALID_CUTOFF = "INVALID_CUTOFF"
    INVALID_RELEVANCE_GRADE = "INVALID_RELEVANCE_GRADE"
    INVALID_IDENTIFIER = "INVALID_IDENTIFIER"
    INVALID_RANKING = "INVALID_RANKING"
    DUPLICATE_RESULT_ID = "DUPLICATE_RESULT_ID"
    UNKNOWN_CORPUS_ID = "UNKNOWN_CORPUS_ID"
    UNKNOWN_JUDGMENT_ID = "UNKNOWN_JUDGMENT_ID"
    INVALID_ELIGIBILITY = "INVALID_ELIGIBILITY"
    UNKNOWN_ELIGIBILITY = "UNKNOWN_ELIGIBILITY"
    UNAUTHORIZED_RESULT = "UNAUTHORIZED_RESULT"
    INVALID_MEAN_VALUE = "INVALID_MEAN_VALUE"


class MetricInputError(ValueError):
    """Sanitized validation or authorization-scoring rejection."""

    def __init__(self, code: MetricErrorCode):
        self.code = code
        super().__init__(code.value)


def _ordered_values(value: object) -> tuple[object, ...] | None:
    if isinstance(value, (str, bytes, bytearray)) or not isinstance(value, Sequence):
        return None
    return tuple(value)


def _valid_id(value: object) -> bool:
    return type(value) is str and bool(value.strip())


def validate_and_normalize(metric_input: object) -> _ValidatedInput:
    """Validate all scoring inputs and snapshot them into immutable values."""
    if not isinstance(metric_input, MetricInput):
        raise MetricInputError(MetricErrorCode.INVALID_INPUT)

    if type(metric_input.query_id) is not str or not metric_input.query_id.strip():
        raise MetricInputError(MetricErrorCode.INVALID_IDENTIFIER)

    if type(metric_input.cutoff) is not int or metric_input.cutoff <= 0:
        raise MetricInputError(MetricErrorCode.INVALID_CUTOFF)

    if type(metric_input.eligibility_complete) is not bool:
        raise MetricInputError(MetricErrorCode.INVALID_ELIGIBILITY)
    if not metric_input.eligibility_complete:
        raise MetricInputError(MetricErrorCode.UNKNOWN_ELIGIBILITY)

    known_values = _ordered_values(metric_input.known_corpus_ids)
    eligible_values = _ordered_values(metric_input.eligible_corpus_ids)
    if known_values is None or eligible_values is None:
        raise MetricInputError(MetricErrorCode.INVALID_ELIGIBILITY)
    if any(not _valid_id(value) for value in known_values + eligible_values):
        raise MetricInputError(MetricErrorCode.INVALID_IDENTIFIER)
    known = frozenset(known_values)
    eligible = frozenset(eligible_values)
    if len(known) != len(known_values) or len(eligible) != len(eligible_values):
        raise MetricInputError(MetricErrorCode.INVALID_ELIGIBILITY)
    if not eligible.issubset(known):
        raise MetricInputError(MetricErrorCode.INVALID_ELIGIBILITY)

    judgments_value = metric_input.relevance_judgments
    if not isinstance(judgments_value, Mapping):
        raise MetricInputError(MetricErrorCode.INVALID_RELEVANCE_GRADE)
    judgments: dict[str, int] = {}
    for corpus_id, grade in judgments_value.items():
        if not _valid_id(corpus_id):
            raise MetricInputError(MetricErrorCode.INVALID_IDENTIFIER)
        if corpus_id not in known:
            raise MetricInputError(MetricErrorCode.UNKNOWN_JUDGMENT_ID)
        if type(grade) is not int or not 0 <= grade <= 3:
            raise MetricInputError(MetricErrorCode.INVALID_RELEVANCE_GRADE)
        judgments[corpus_id] = grade

    ranking_values = _ordered_values(metric_input.ranking)
    if ranking_values is None:
        raise MetricInputError(MetricErrorCode.INVALID_RANKING)
    if any(not _valid_id(corpus_id) for corpus_id in ranking_values):
        raise MetricInputError(MetricErrorCode.INVALID_IDENTIFIER)

    # Precedence: unknown IDs, unauthorized output, then duplicates. This
    # ensures a duplicate cannot hide an unauthorized result.
    if any(corpus_id not in known for corpus_id in ranking_values):
        raise MetricInputError(MetricErrorCode.UNKNOWN_CORPUS_ID)
    if any(corpus_id not in eligible for corpus_id in ranking_values):
        raise MetricInputError(MetricErrorCode.UNAUTHORIZED_RESULT)
    if len(set(ranking_values)) != len(ranking_values):
        raise MetricInputError(MetricErrorCode.DUPLICATE_RESULT_ID)

    return _ValidatedInput(
        query_id=metric_input.query_id,
        known_corpus_ids=known,
        eligible_corpus_ids=eligible,
        relevance_judgments=MappingProxyType(judgments),
        ranking=tuple(ranking_values),
        cutoff=metric_input.cutoff,
    )
