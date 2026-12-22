"""Replay precomputed reranker scores so Chat can evaluate variants B and C.

Scoring needs the BGE model, which lives in the Retrieval service's own environment.
The evaluation therefore runs in two steps: Chat exports the exact question/passage
pairs of its synthetic pools, Retrieval scores them once with B and C, and Chat replays
those scores through ``RerankerPort``. Ties are broken by corpus id, as in Retrieval.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

from app.evaluation.dataset import EvalChunk, EvalDataset
from app.evaluation.ports import VariantUnavailable

PAIRS_FORMAT = "chat-eval-pairs-v1"
SCORES_FORMAT = "chat-eval-rerank-scores-v1"


def export_pairs(dataset: EvalDataset) -> dict[str, Any]:
    """Every distinct (question, passage) pair a reranker could be asked to score."""
    pairs: dict[tuple[str, str], str] = {}
    for case in dataset.cases:
        for chunk in case.pool:
            key = (case.question, chunk.corpus_id)
            if pairs.setdefault(key, chunk.text) != chunk.text:
                raise ValueError(f"corpus id {chunk.corpus_id} has two texts")
    return {
        "format": PAIRS_FORMAT,
        "dataset_fingerprint": dataset.fingerprint,
        "pairs": [
            {"question": question, "corpus_id": corpus_id, "text": text}
            for (question, corpus_id), text in sorted(pairs.items())
        ],
    }


class ScoreTableReranker:
    """A ``RerankerPort`` that orders chunks by precomputed scores."""

    def __init__(self, version: str, scores: dict[str, dict[str, float]]) -> None:
        self.version = version
        self._scores = scores

    async def rerank(self, question: str, chunks: list[EvalChunk]) -> list[str]:
        table = self._scores.get(question, {})
        missing = [chunk.corpus_id for chunk in chunks if chunk.corpus_id not in table]
        if missing:
            raise VariantUnavailable(f"no reranker score for {len(missing)} passage(s)")
        return [
            corpus_id
            for corpus_id in sorted(
                (chunk.corpus_id for chunk in chunks),
                key=lambda corpus_id: (-table[corpus_id], corpus_id),
            )
        ]


def load_score_table(
    path: Path, reranker: str, dataset_fingerprint: str
) -> ScoreTableReranker:
    """Load one reranker ("base" or "finetuned") scored for this exact dataset."""
    data = json.loads(path.read_text(encoding="utf-8"))
    if data.get("format") != SCORES_FORMAT:
        raise ValueError("unexpected reranker score file format")
    if data.get("dataset_fingerprint") != dataset_fingerprint:
        raise ValueError("reranker scores were computed for another dataset")
    entry = data.get("rerankers", {}).get(reranker) or {}
    if not entry:
        raise ValueError(f"reranker score file has no '{reranker}' reranker")
    version = entry.get("version")
    if not isinstance(version, str) or not version.strip():
        raise ValueError("reranker version is missing")
    scores: dict[str, dict[str, float]] = {}
    for row in entry.get("scores", []):
        score = row.get("score")
        if (
            type(score) not in (int, float)
            or not math.isfinite(score)
            or not isinstance(row.get("question"), str)
            or not isinstance(row.get("corpus_id"), str)
        ):
            raise ValueError("invalid reranker score row")
        table = scores.setdefault(row["question"], {})
        if row["corpus_id"] in table:
            raise ValueError("duplicate reranker score")
        table[row["corpus_id"]] = float(score)
    if not scores:
        raise ValueError("reranker score file has no scores")
    return ScoreTableReranker(version, scores)
