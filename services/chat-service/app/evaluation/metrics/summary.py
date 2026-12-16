"""Aggregate metrics per cohort (split). Hard cases are never mixed into the
quality cohorts' averages: each cohort is summarized on its own."""

from __future__ import annotations

from collections.abc import Iterable

from app.evaluation.metrics.citation_accuracy import citation_precision
from app.evaluation.metrics.faithfulness import Labels, faithfulness_from_labels
from app.evaluation.metrics.latency import latency_summary
from app.evaluation.metrics.refusal_accuracy import refusal_metrics
from app.evaluation.metrics.types import MetricValue
from app.evaluation.observation import Observation


def _serialize(value):
    if isinstance(value, MetricValue):
        return value.to_dict()
    if isinstance(value, dict):
        return {key: _serialize(item) for key, item in value.items()}
    return value


def summarize_cohort(rows: list[Observation], labels: Labels | None = None) -> dict:
    forbidden = sum(1 for o in rows if o.forbidden_hit)
    matched = sum(1 for o in rows if o.outcome_matches)
    result: dict = {
        "cases": len(rows),
        "expected_outcome_match": MetricValue.ratio(
            matched, len(rows), "no cases"
        ),
        "forbidden_content_hits": forbidden,
    }
    result.update(citation_precision(rows))
    result.update(refusal_metrics(rows))
    result.update(faithfulness_from_labels(rows, labels))
    result["latency"] = latency_summary(rows)
    return _serialize(result)


def summarize(
    observations: Iterable[Observation], labels: Labels | None = None
) -> dict[str, dict]:
    rows = list(observations)
    cohorts: dict[str, list[Observation]] = {}
    for observation in rows:
        cohorts.setdefault(observation.split, []).append(observation)
    summary = {name: summarize_cohort(group, labels) for name, group in sorted(cohorts.items())}
    summary["all (descriptive only)"] = summarize_cohort(rows, labels)
    return summary
