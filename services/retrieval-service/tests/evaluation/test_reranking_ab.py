from collections.abc import Sequence
from pathlib import Path

import pytest

from app.retrieval.reranker import CrossEncoderReranker, RankedPassage, RerankOutcome
from evaluation.reranking.ab import render_markdown, run_ab

DATASET = Path(__file__).resolve().parents[2] / "evaluation" / "datasets" / "synthetic-se-v0.1"


class OracleScorer:
    """Scores passages by their qrels grade for the current query (fixture only)."""

    def __init__(self, grades_by_text: dict[str, dict[str, int]]) -> None:
        self._grades = grades_by_text

    def score(self, query: str, passages: Sequence[str]) -> Sequence[float]:
        grades = self._grades.get(query, {})
        return [float(grades.get(text, 0)) for text in passages]


def _oracle_reranker() -> CrossEncoderReranker:
    from evaluation.dataset.loader import load_dataset
    from evaluation.runner.planner import index_dataset

    indexes = index_dataset(load_dataset(DATASET))
    grades: dict[str, dict[str, int]] = {}
    for query_id, judgments in indexes.qrels_by_query.items():
        query = indexes.queries_by_id[query_id].query
        grades[query] = {
            indexes.corpus_by_id[corpus_id].text: grade for corpus_id, grade in judgments.items()
        }
    return CrossEncoderReranker(
        OracleScorer(grades), version="oracle-fixture", timeout_seconds=5, max_candidates=20
    )


async def test_ab_uses_same_pool_and_oracle_b_is_not_worse() -> None:
    reranker = _oracle_reranker()
    try:
        report = await run_ab(DATASET, reranker, split="test", final_k=3)
    finally:
        reranker.close()

    assert len(report.queries) == 10
    for item in report.queries:
        assert set(item.b_final_ids) <= set(item.candidate_ids)
        assert set(item.a_final_ids) <= set(item.candidate_ids)
        assert len(item.a_final_ids) == len(item.b_final_ids) == 3
    for name in ("recall_at_k", "ndcg_at_k", "reciprocal_rank_at_k"):
        if report.a_means[name] is not None:
            assert report.b_means[name] >= report.a_means[name]
    assert report.reranker_version == "oracle-fixture"
    assert report.latency_ms["p50"] is not None
    markdown = render_markdown(report)
    assert "does not model vector similarity" in markdown
    assert report.to_dict()["config"]["a_source_profile"] == "seeded_eligible"


async def test_ab_is_repeatable() -> None:
    reranker = _oracle_reranker()
    try:
        first = await run_ab(DATASET, reranker, split="development")
        second = await run_ab(DATASET, reranker, split="development")
    finally:
        reranker.close()
    assert [q.b_final_ids for q in first.queries] == [q.b_final_ids for q in second.queries]
    assert first.b_means == second.b_means


class DroppingReranker:
    version = "drops"

    async def rerank(self, query, passages):
        ranked = tuple(RankedPassage(p.passage_id, 0.0, i) for i, p in enumerate(passages[1:], 1))
        return RerankOutcome("drops", ranked, 0.0)


async def test_ab_rejects_non_permutation_output() -> None:
    with pytest.raises(RuntimeError):
        await run_ab(DATASET, DroppingReranker(), split="test")


async def test_ab_rejects_unexpected_dataset_fingerprint() -> None:
    with pytest.raises(ValueError):
        await run_ab(DATASET, DroppingReranker(), expected_dataset_fingerprint="0" * 64)


def test_cli_keeps_v01_as_default_and_accepts_another_frozen_dataset():
    from evaluation.reranking.cli import _parser
    from evaluation.runner.executor import EXPECTED_DATASET_FINGERPRINT

    base = ["--dataset", "d", "--output-dir", "o"]
    assert _parser().parse_args(base).expected_dataset_fingerprint == EXPECTED_DATASET_FINGERPRINT
    v02 = "64de87496d43dafe847e9d5038ca43a222e3ca71cbd41ddaee6cf8a0b323de5a"
    args = _parser().parse_args([*base, "--expected-dataset-fingerprint", v02])
    assert args.expected_dataset_fingerprint == v02


async def test_v02_needs_its_own_fingerprint():
    v02 = DATASET.with_name("synthetic-se-v0.2")
    with pytest.raises(ValueError, match="fingerprint"):
        await run_ab(v02, _oracle_reranker())
