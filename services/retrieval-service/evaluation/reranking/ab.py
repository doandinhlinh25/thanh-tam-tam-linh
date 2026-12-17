"""Run Variant A and Variant B over the same synthetic queries and candidate pools.

Variant A is the existing ``seeded_eligible`` synthetic source. It does not model
vector similarity, so results show whether the reranker orders the authorized pool
by relevance; they are not a claim about B versus a real dense A (ADR-0002).
"""

from __future__ import annotations

import asyncio
import math
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

from app.retrieval.reranker import Reranker, RerankPassage
from evaluation.dataset.loader import load_dataset
from evaluation.dataset.validator import validate_dataset
from evaluation.metrics import MetricInput, arithmetic_mean, evaluate_ranking
from evaluation.runner.config import RunConfig
from evaluation.runner.executor import EXPECTED_DATASET_FINGERPRINT
from evaluation.runner.planner import index_dataset, plan_cases
from evaluation.runner.source import SyntheticCandidateSource

AB_REPORT_SCHEMA = "rerank-ab-report-v1"
A_SOURCE_PROFILE = "seeded_eligible"
METRICS = ("recall_at_k", "precision_at_k", "reciprocal_rank_at_k", "ndcg_at_k", "hit_at_k")


@dataclass(frozen=True, slots=True)
class QueryComparison:
    query_id: str
    category: str
    language: str
    candidate_ids: tuple[str, ...]
    a_final_ids: tuple[str, ...]
    b_final_ids: tuple[str, ...]
    a_metrics: dict[str, float | None]
    b_metrics: dict[str, float | None]
    rerank_latency_ms: float


@dataclass(frozen=True, slots=True)
class ABReport:
    schema_version: str
    dataset_id: str
    dataset_version: str
    dataset_fingerprint: str
    split: str
    seed: int
    candidate_k: int
    final_k: int
    a_source_profile: str
    reranker_version: str
    queries: tuple[QueryComparison, ...]
    a_means: dict[str, float | None]
    b_means: dict[str, float | None]
    latency_ms: dict[str, float | None]

    def to_dict(self) -> dict[str, object]:
        return {
            "schema_version": self.schema_version,
            "dataset": {
                "id": self.dataset_id,
                "version": self.dataset_version,
                "fingerprint": self.dataset_fingerprint,
            },
            "config": {
                "split": self.split,
                "seed": self.seed,
                "candidate_k": self.candidate_k,
                "final_k": self.final_k,
                "a_source_profile": self.a_source_profile,
                "reranker_version": self.reranker_version,
            },
            "means": {"A": self.a_means, "B": self.b_means},
            "rerank_latency_ms": self.latency_ms,
            "queries": [
                {
                    "query_id": item.query_id,
                    "category": item.category,
                    "language": item.language,
                    "candidate_ids": list(item.candidate_ids),
                    "a_final_ids": list(item.a_final_ids),
                    "b_final_ids": list(item.b_final_ids),
                    "a_metrics": item.a_metrics,
                    "b_metrics": item.b_metrics,
                    "rerank_latency_ms": item.rerank_latency_ms,
                }
                for item in self.queries
            ],
        }


def _metric_values(result: object) -> dict[str, float | None]:
    values: dict[str, float | None] = {}
    for name in METRICS:
        metric = getattr(result, name)
        values[name] = float(metric.value) if metric.status == "defined" else None
    return values


def _means(rows: Sequence[dict[str, float | None]]) -> dict[str, float | None]:
    means: dict[str, float | None] = {}
    for name in METRICS:
        defined = [row[name] for row in rows if row[name] is not None]
        means[name] = arithmetic_mean(defined).value if defined else None
    return means


def _percentile(values: Sequence[float], percentile: float) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    index = max(0, math.ceil(percentile / 100 * len(ordered)) - 1)
    return ordered[index]


async def run_ab(
    dataset_dir: str | Path,
    reranker: Reranker,
    *,
    split: str = "test",
    seed: int = 42,
    candidate_k: int = 20,
    final_k: int = 8,
    expected_dataset_fingerprint: str | None = EXPECTED_DATASET_FINGERPRINT,
) -> ABReport:
    """Evaluate A and B on the same quality cases and the same authorized candidate pools."""
    config = RunConfig(
        source_profile=A_SOURCE_PROFILE,
        seed=seed,
        split=split,
        candidate_k=candidate_k,
        final_k=final_k,
        suite="quality",
    )
    dataset = load_dataset(dataset_dir)
    validation = validate_dataset(dataset)
    if (
        expected_dataset_fingerprint
        and validation.dataset_fingerprint != expected_dataset_fingerprint
    ):
        raise ValueError("dataset fingerprint differs from expected frozen dataset")
    indexes = index_dataset(dataset)
    source = SyntheticCandidateSource(indexes.qrels_by_query)
    comparisons: list[QueryComparison] = []

    for case in plan_cases(dataset, config, indexes):
        outcome = source.execute(case, config)
        if outcome.status != "SUCCESS" or outcome.observed_candidate_ids is None:
            raise RuntimeError("Variant A source did not return a candidate pool")
        pool = tuple(str(item) for item in outcome.observed_candidate_ids)
        passages = [
            RerankPassage(corpus_id, indexes.corpus_by_id[corpus_id].text) for corpus_id in pool
        ]
        reranked = await reranker.rerank(case.query.query, passages)
        b_order = tuple(item.passage_id for item in reranked.ranked)
        if sorted(b_order) != sorted(pool):
            raise RuntimeError("reranker output is not a permutation of the authorized pool")
        a_final = pool[:final_k]
        b_final = b_order[:final_k]
        qrels = indexes.qrels_by_query.get(case.query_id, {})
        a_result, b_result = (
            evaluate_ranking(
                MetricInput(
                    query_id=case.query_id,
                    known_corpus_ids=case.known_corpus_ids,
                    eligible_corpus_ids=case.eligible_corpus_ids,
                    eligibility_complete=case.eligibility_complete,
                    relevance_judgments=qrels,
                    ranking=ranking,
                    cutoff=final_k,
                )
            )
            for ranking in (a_final, b_final)
        )
        comparisons.append(
            QueryComparison(
                query_id=case.query_id,
                category=case.category,
                language=case.query.language,
                candidate_ids=pool,
                a_final_ids=a_final,
                b_final_ids=b_final,
                a_metrics=_metric_values(a_result),
                b_metrics=_metric_values(b_result),
                rerank_latency_ms=reranked.latency_ms,
            )
        )

    latencies = [item.rerank_latency_ms for item in comparisons]
    return ABReport(
        schema_version=AB_REPORT_SCHEMA,
        dataset_id=validation.dataset_id,
        dataset_version=validation.dataset_version,
        dataset_fingerprint=validation.dataset_fingerprint,
        split=split,
        seed=seed,
        candidate_k=candidate_k,
        final_k=final_k,
        a_source_profile=A_SOURCE_PROFILE,
        reranker_version=reranker.version,
        queries=tuple(comparisons),
        a_means=_means([item.a_metrics for item in comparisons]),
        b_means=_means([item.b_metrics for item in comparisons]),
        latency_ms={
            "p50": _percentile(latencies, 50),
            "p95": _percentile(latencies, 95),
            "max": max(latencies) if latencies else None,
        },
    )


def run_ab_sync(dataset_dir: str | Path, reranker: Reranker, **kwargs: object) -> ABReport:
    return asyncio.run(run_ab(dataset_dir, reranker, **kwargs))  # type: ignore[arg-type]


def render_markdown(report: ABReport) -> str:
    lines = [
        "# Offline reranker A/B report",
        "",
        f"- Dataset: {report.dataset_id} {report.dataset_version} "
        f"(fingerprint `{report.dataset_fingerprint[:12]}`)",
        f"- Split: {report.split}, queries: {len(report.queries)}, seed: {report.seed}",
        f"- candidate_k: {report.candidate_k}, final_k: {report.final_k}",
        f"- A: synthetic `{report.a_source_profile}` order (does not model vector similarity)",
        f"- B: reranker `{report.reranker_version}` over the same pool",
        "",
        f"| Metric @{report.final_k} | A | B |",
        "| --- | ---: | ---: |",
    ]
    for name in METRICS:
        lines.append(f"| {name} | {_fmt(report.a_means[name])} | {_fmt(report.b_means[name])} |")
    lines += [
        "",
        f"Rerank latency ms: p50 {_fmt(report.latency_ms['p50'])}, "
        f"p95 {_fmt(report.latency_ms['p95'])}, max {_fmt(report.latency_ms['max'])}.",
        "",
        "Means use only queries where the metric is defined (unanswerable queries have no "
        "relevant passage). Synthetic, draft qrels; not a production quality claim.",
        "",
    ]
    return "\n".join(lines)


def _fmt(value: float | None) -> str:
    return "n/a" if value is None else f"{value:.4f}"
