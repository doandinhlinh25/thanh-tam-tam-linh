"""Refusal accuracy, false refusal / false answer and technical-error rates.

Only *decided* cases (the expected and the actual outcome are both answered or
insufficient_evidence) enter refusal accuracy. Technical errors are never
folded into refusals: they are reported on their own.
"""

from __future__ import annotations

from collections.abc import Iterable

from app.evaluation.metrics.types import MetricValue
from app.evaluation.observation import (
    ANSWERED,
    DECIDED,
    REFUSED,
    TECHNICAL_ERROR,
    Observation,
)


def refusal_metrics(observations: Iterable[Observation]) -> dict:
    rows = list(observations)
    decided = [
        o for o in rows if o.expected_outcome in DECIDED and o.actual_outcome in DECIDED
    ]
    correct = sum(1 for o in decided if o.expected_outcome == o.actual_outcome)
    expected_answered = [o for o in decided if o.expected_outcome == ANSWERED]
    expected_refused = [o for o in decided if o.expected_outcome == REFUSED]
    false_refusals = sum(1 for o in expected_answered if o.actual_outcome == REFUSED)
    false_answers = sum(1 for o in expected_refused if o.actual_outcome == ANSWERED)
    with_support = [o for o in rows if o.support_in_context is not None]
    in_context = sum(1 for o in with_support if o.support_in_context)
    # A refusal with no supporting chunk in context is a retrieval miss; only a
    # refusal *with* support in context points at generation/gating.
    generation_false_refusals = sum(
        1
        for o in expected_answered
        if o.actual_outcome == REFUSED and o.support_in_context
    )

    technical = [o for o in rows if o.actual_outcome == TECHNICAL_ERROR]
    unexpected = [o for o in technical if o.expected_outcome != TECHNICAL_ERROR]
    expected_in_decided_space = [o for o in rows if o.expected_outcome in DECIDED]
    broken_decisions = [
        o for o in expected_in_decided_space if o.actual_outcome == TECHNICAL_ERROR
    ]
    return {
        "refusal_accuracy": MetricValue.ratio(
            correct, len(decided), "no decided cases"
        ),
        "false_refusal_rate": MetricValue.ratio(
            false_refusals, len(expected_answered), "no answerable cases were decided"
        ),
        "false_answer_rate": MetricValue.ratio(
            false_answers, len(expected_refused), "no unanswerable cases were decided"
        ),
        "decided_cases": len(decided),
        "support_in_context_rate": MetricValue.ratio(
            in_context, len(with_support), "no cases with supporting chunks"
        ),
        "false_refusals_with_support_in_context": generation_false_refusals,
        "excluded_technical_errors": len(broken_decisions),
        "technical_error_rate": MetricValue.ratio(
            len(technical), len(rows), "no executed cases"
        ),
        "unexpected_technical_error_rate": MetricValue.ratio(
            len(unexpected), len(rows), "no executed cases"
        ),
        "technical_errors_by_code": _count_by_code(technical),
    }


def _count_by_code(observations: Iterable[Observation]) -> dict[str, int]:
    counts: dict[str, int] = {}
    for observation in observations:
        code = observation.error_code or "UNKNOWN"
        counts[code] = counts.get(code, 0) + 1
    return dict(sorted(counts.items()))
