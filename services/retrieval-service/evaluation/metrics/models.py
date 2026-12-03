from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Literal


@dataclass(frozen=True, slots=True)
class MetricInput:
    """Caller-supplied, per-query inputs; validated by ``evaluate_ranking``."""

    query_id: str
    known_corpus_ids: Sequence[str]
    eligible_corpus_ids: Sequence[str]
    eligibility_complete: bool
    relevance_judgments: Mapping[str, int]
    ranking: Sequence[str]
    cutoff: int


@dataclass(frozen=True, slots=True)
class MetricValue:
    value: float | int | None
    status: Literal["defined", "undefined"]
    reason: str | None = None


@dataclass(frozen=True, slots=True)
class MetricDiagnostics:
    known_corpus_count: int
    eligible_corpus_count: int
    eligible_judged_count: int
    known_relevant_count: int
    returned_count: int
    evaluated_count: int
    relevant_returned_count: int
    judged_returned_count: int
    unjudged_returned_count: int
    first_relevant_rank: int | None
    dcg: float
    idcg: float
    eligible_judgment_coverage: MetricValue
    returned_judgment_coverage: MetricValue


@dataclass(frozen=True, slots=True)
class QueryMetricResult:
    query_id: str
    cutoff: int
    recall_at_k: MetricValue
    precision_at_k: MetricValue
    reciprocal_rank_at_k: MetricValue
    ndcg_at_k: MetricValue
    hit_at_k: MetricValue
    diagnostics: MetricDiagnostics


@dataclass(frozen=True, slots=True)
class MeanResult:
    value: float | None
    status: Literal["defined", "undefined"]
    reason: str | None = None


@dataclass(frozen=True, slots=True)
class _ValidatedInput:
    query_id: str
    known_corpus_ids: frozenset[str]
    eligible_corpus_ids: frozenset[str]
    relevance_judgments: Mapping[str, int]
    ranking: tuple[str, ...]
    cutoff: int
