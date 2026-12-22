"""Scoring Chat's evaluation pairs, without ML packages."""

import json

import pytest

from evaluation.reranking.score_pairs import (
    BATCH,
    PAIRS_FORMAT,
    SCORES_FORMAT,
    build_table,
    read_pairs,
)

SHA = "6b38d222c67b039538a94d2f1be0adb25f473778f3aa36a80495e430568f4c55"


def _pairs(count):
    return {
        "format": PAIRS_FORMAT,
        "dataset_fingerprint": "f" * 64,
        "pairs": [
            {"question": f"q{i % 3}", "corpus_id": f"c-{i}", "text": f"text {i}"}
            for i in range(count)
        ],
    }


def test_table_keeps_ids_and_both_scores_across_batches():
    data = _pairs(BATCH + 5)
    calls = []

    def score(batch):
        calls.append(len(batch))
        return [float(len(t)) for _, t in batch], [-float(len(t)) for _, t in batch]

    table = build_table(data, score, projection_sha256=SHA)
    assert calls == [BATCH, 5]
    assert table["format"] == SCORES_FORMAT and table["dataset_fingerprint"] == "f" * 64
    base, tuned = table["rerankers"]["base"], table["rerankers"]["finetuned"]
    assert tuned["version"].endswith(SHA[:16])
    assert [r["corpus_id"] for r in base["scores"]] == [p["corpus_id"] for p in data["pairs"]]
    assert all(
        set(r) == {"question", "corpus_id", "score"} for r in base["scores"] + tuned["scores"]
    )
    assert base["scores"][0]["score"] == -tuned["scores"][0]["score"]


def test_non_finite_or_short_scores_are_rejected():
    data = _pairs(2)
    with pytest.raises(ValueError, match="Invalid scores"):
        build_table(
            data, lambda b: ([float("nan")] * len(b), [0.0] * len(b)), projection_sha256=SHA
        )
    with pytest.raises(ValueError, match="wrong number"):
        build_table(data, lambda b: ([0.0], [0.0]), projection_sha256=SHA)


def test_pairs_file_must_be_chat_pairs_without_duplicates(tmp_path):
    path = tmp_path / "pairs.json"
    data = _pairs(2)
    path.write_text(json.dumps(data), encoding="utf-8")
    assert len(read_pairs(path)["pairs"]) == 2
    data["pairs"].append(dict(data["pairs"][0]))
    path.write_text(json.dumps(data), encoding="utf-8")
    with pytest.raises(ValueError, match="Duplicate"):
        read_pairs(path)
    path.write_text(json.dumps({"format": "other", "pairs": []}), encoding="utf-8")
    with pytest.raises(ValueError, match="Expected"):
        read_pairs(path)
