"""Variants B and C replay reranker scores computed outside Chat."""

import asyncio
import json

import pytest

from app.evaluation import cli
from app.evaluation.config import EvalRunConfig
from app.evaluation.dataset import load_dataset
from app.evaluation.ports import VariantUnavailable
from app.evaluation.runner import run_evaluation
from app.evaluation.score_table import (
    PAIRS_FORMAT,
    SCORES_FORMAT,
    ScoreTableReranker,
    export_pairs,
    load_score_table,
)


@pytest.fixture(scope="module")
def dataset():
    return load_dataset()


def _table(dataset, version="bge-test", score=None, reranker="base"):
    pairs = export_pairs(dataset)["pairs"]
    rows = [
        {
            "question": pair["question"],
            "corpus_id": pair["corpus_id"],
            # Reverse alphabetical by default, so the order visibly changes.
            "score": score(pair) if score else -sum(map(ord, pair["corpus_id"])),
        }
        for pair in pairs
    ]
    return {
        "format": SCORES_FORMAT,
        "dataset_fingerprint": dataset.fingerprint,
        "rerankers": {reranker: {"version": version, "scores": rows}},
    }


def test_export_covers_every_pool_chunk_once(dataset):
    data = export_pairs(dataset)
    assert data["format"] == PAIRS_FORMAT
    assert data["dataset_fingerprint"] == dataset.fingerprint
    keys = {(p["question"], p["corpus_id"]) for p in data["pairs"]}
    assert len(keys) == len(data["pairs"])
    expected = {
        (c.question, chunk.corpus_id) for c in dataset.cases for chunk in c.pool
    }
    assert keys == expected


def test_ties_break_by_corpus_id_and_missing_scores_fail(dataset):
    case = next(c for c in dataset.cases if len(c.pool) > 2)
    tied = ScoreTableReranker(
        "v",
        {case.question: dict.fromkeys((chunk.corpus_id for chunk in case.pool), 1.0)},
    )
    order = asyncio.run(tied.rerank(case.question, list(reversed(case.pool))))
    assert order == sorted(chunk.corpus_id for chunk in case.pool)
    partial = ScoreTableReranker("v", {case.question: {case.pool[0].corpus_id: 1.0}})
    with pytest.raises(VariantUnavailable):
        asyncio.run(partial.rerank(case.question, list(case.pool)))


def test_loader_rejects_another_dataset_or_missing_reranker(dataset, tmp_path):
    path = tmp_path / "scores.json"
    path.write_text(json.dumps(_table(dataset)), encoding="utf-8")
    assert load_score_table(path, "base", dataset.fingerprint).version == "bge-test"
    with pytest.raises(ValueError, match="another dataset"):
        load_score_table(path, "base", "0" * 64)
    with pytest.raises(ValueError, match="finetuned"):
        load_score_table(path, "finetuned", dataset.fingerprint)
    bad = _table(dataset, score=lambda _pair: float("nan"))
    path.write_text(json.dumps(bad), encoding="utf-8")
    with pytest.raises(ValueError, match="invalid"):
        load_score_table(path, "base", dataset.fingerprint)


def test_variant_b_runs_with_the_score_table_and_records_its_version(dataset, tmp_path):
    path = tmp_path / "scores.json"
    path.write_text(json.dumps(_table(dataset)), encoding="utf-8")
    reranker = load_score_table(path, "base", dataset.fingerprint)
    result = asyncio.run(
        run_evaluation(
            dataset, EvalRunConfig(variant="B", split="test"), reranker=reranker
        )
    )
    assert result.run_status != "not_run"
    assert result.reranker_version == "bge-test"
    assert result.observations and all(o.variant == "B" for o in result.observations)


def test_cli_exports_pairs_and_rejects_scores_for_variant_a(dataset, tmp_path, capsys):
    pairs = tmp_path / "pairs.json"
    assert cli.main(["export-pairs", "--output", str(pairs)]) == 0
    assert json.loads(pairs.read_text(encoding="utf-8"))["pairs"]
    assert cli.main(["export-pairs", "--output", str(pairs)]) == 2  # never overwrite
    scores = tmp_path / "scores.json"
    scores.write_text(json.dumps(_table(dataset)), encoding="utf-8")
    code = cli.main(
        [
            "run",
            "--variant",
            "A",
            "--reranker-scores",
            str(scores),
            "--output",
            str(tmp_path / "report"),
        ]
    )
    assert code == 2
    assert "variants B and C only" in capsys.readouterr().err
