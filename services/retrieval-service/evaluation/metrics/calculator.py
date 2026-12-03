from __future__ import annotations

import math

from evaluation.metrics.models import (
    MetricDiagnostics,
    MetricValue,
    QueryMetricResult,
    _ValidatedInput,
)
from evaluation.metrics.validation import validate_and_normalize

_BINARY_RELEVANCE_THRESHOLD = 2


def _defined(value: float | int) -> MetricValue:
    return MetricValue(value=value, status="defined")


def _undefined(reason: str) -> MetricValue:
    return MetricValue(value=None, status="undefined", reason=reason)


def _dcg(grades: tuple[int, ...]) -> float:
    terms = ((2**grade - 1) / math.log2(rank + 1) for rank, grade in enumerate(grades, 1))
    return math.fsum(terms)


def _calculate(data: _ValidatedInput) -> QueryMetricResult:
    top_k = data.ranking[: data.cutoff]
    relevant = frozenset(
        corpus_id
        for corpus_id, grade in data.relevance_judgments.items()
        if corpus_id in data.eligible_corpus_ids and grade >= _BINARY_RELEVANCE_THRESHOLD
    )
    relevant_returned_count = sum(corpus_id in relevant for corpus_id in top_k)
    judged_returned_count = sum(corpus_id in data.relevance_judgments for corpus_id in top_k)
    evaluated_count = len(top_k)
    first_relevant_rank = next(
        (rank for rank, corpus_id in enumerate(top_k, start=1) if corpus_id in relevant),
        None,
    )

    dcg = _dcg(tuple(data.relevance_judgments.get(corpus_id, 0) for corpus_id in top_k))
    ideal_grades = tuple(
        sorted(
            (
                grade
                for corpus_id, grade in data.relevance_judgments.items()
                if corpus_id in data.eligible_corpus_ids
            ),
            reverse=True,
        )[: data.cutoff]
    )
    idcg = _dcg(ideal_grades)

    if relevant:
        recall = _defined(relevant_returned_count / len(relevant))
    else:
        recall = _undefined("no_known_relevant_items")
    if first_relevant_rank is None:
        reciprocal_rank = _defined(0.0)
    else:
        reciprocal_rank = _defined(1.0 / first_relevant_rank)
    if idcg == 0.0:
        ndcg = _undefined("zero_ideal_dcg")
    else:
        ndcg_value = dcg / idcg
        if not math.isfinite(ndcg_value) or ndcg_value < 0.0 or ndcg_value > 1.0 + 1e-12:
            raise ArithmeticError("nDCG result violated numeric bounds")
        ndcg = _defined(ndcg_value)

    if data.eligible_corpus_ids:
        eligible_judged_count = sum(
            corpus_id in data.relevance_judgments for corpus_id in data.eligible_corpus_ids
        )
        eligible_coverage = _defined(eligible_judged_count / len(data.eligible_corpus_ids))
    else:
        eligible_judged_count = 0
        eligible_coverage = _undefined("empty_eligible_corpus")

    if evaluated_count:
        returned_coverage = _defined(judged_returned_count / evaluated_count)
    else:
        returned_coverage = _undefined("empty_evaluated_ranking")

    diagnostics = MetricDiagnostics(
        known_corpus_count=len(data.known_corpus_ids),
        eligible_corpus_count=len(data.eligible_corpus_ids),
        eligible_judged_count=eligible_judged_count,
        known_relevant_count=len(relevant),
        returned_count=len(data.ranking),
        evaluated_count=evaluated_count,
        relevant_returned_count=relevant_returned_count,
        judged_returned_count=judged_returned_count,
        unjudged_returned_count=evaluated_count - judged_returned_count,
        first_relevant_rank=first_relevant_rank,
        dcg=dcg,
        idcg=idcg,
        eligible_judgment_coverage=eligible_coverage,
        returned_judgment_coverage=returned_coverage,
    )
    return QueryMetricResult(
        query_id=data.query_id,
        cutoff=data.cutoff,
        recall_at_k=recall,
        precision_at_k=_defined(relevant_returned_count / data.cutoff),
        reciprocal_rank_at_k=reciprocal_rank,
        ndcg_at_k=ndcg,
        hit_at_k=_defined(int(relevant_returned_count > 0)),
        diagnostics=diagnostics,
    )


def evaluate_ranking(metric_input: object) -> QueryMetricResult:
    """Validate a complete per-query ranking, then compute pure metrics."""
    return _calculate(validate_and_normalize(metric_input))
