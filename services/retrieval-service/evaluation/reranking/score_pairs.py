"""Score Chat's evaluation pairs with B and C so Chat can replay them.

    python -m evaluation.reranking.score_pairs PAIRS BASE HEAD_C SHA256 OUTPUT

PAIRS comes from ``python -m app.evaluation.cli export-pairs`` in chat-service. B is the
original BGE head and C the verified tuned projection, both over one shared feature pass,
as in ``infrastructure/sandbox/qwen_abc.py``. Only ids and scores are written.
"""

from __future__ import annotations

import argparse
import json
import math
from collections.abc import Callable, Sequence
from pathlib import Path

from app.retrieval.tuned import FORMAT, REVISION

PAIRS_FORMAT = "chat-eval-pairs-v1"
SCORES_FORMAT = "chat-eval-rerank-scores-v1"
BATCH = 32


def read_pairs(path: Path) -> dict:
    data = json.loads(path.read_text(encoding="utf-8"))
    pairs = data.get("pairs")
    if data.get("format") != PAIRS_FORMAT or not isinstance(pairs, list) or not pairs:
        raise ValueError("Expected Chat evaluation pairs")
    keys = set()
    for pair in pairs:
        if not all(
            isinstance(pair.get(k), str) and pair[k].strip()
            for k in ("question", "corpus_id", "text")
        ):
            raise ValueError("Invalid pair")
        key = (pair["question"], pair["corpus_id"])
        if key in keys:
            raise ValueError("Duplicate pair")
        keys.add(key)
    return data


def build_table(
    data: dict,
    score: Callable[[Sequence[tuple[str, str]]], tuple[Sequence[float], Sequence[float]]],
    *,
    projection_sha256: str,
) -> dict:
    """Score in batches and keep only question, corpus id and score per reranker."""
    pairs = data["pairs"]
    b_rows, c_rows = [], []
    for start in range(0, len(pairs), BATCH):
        batch = pairs[start : start + BATCH]
        b, c = score([(p["question"], p["text"]) for p in batch])
        if len(b) != len(batch) or len(c) != len(batch):
            raise ValueError("Scorer returned the wrong number of scores")
        for pair, b_score, c_score in zip(batch, b, c, strict=True):
            if not (math.isfinite(b_score) and math.isfinite(c_score)):
                raise ValueError("Invalid scores")
            key = {"question": pair["question"], "corpus_id": pair["corpus_id"]}
            b_rows.append({**key, "score": float(b_score)})
            c_rows.append({**key, "score": float(c_score)})
    return {
        "format": SCORES_FORMAT,
        "dataset_fingerprint": data["dataset_fingerprint"],
        "revision": REVISION,
        "projection_sha256": projection_sha256,
        "rerankers": {
            "base": {"version": f"bge-reranker-v2-m3@{REVISION[:12]}", "scores": b_rows},
            "finetuned": {"version": f"{FORMAT}-{projection_sha256[:16]}", "scores": c_rows},
        },
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("pairs", "base", "head"):
        parser.add_argument(arg, type=Path)
    parser.add_argument("sha256")
    parser.add_argument("output", type=Path)
    parser.add_argument("--threads", type=int, default=4)
    args = parser.parse_args(argv)
    data = read_pairs(args.pairs)

    import torch

    from app.retrieval.tuned import TunedScorer

    torch.set_num_threads(args.threads)
    scorer = TunedScorer(args.base, args.head, args.sha256)
    scorer.load()

    def score(batch):
        with torch.inference_mode():
            features = scorer.encoder.features(batch)
            return scorer.encoder.head(features).flatten().tolist(), scorer.project(features)

    table = build_table(data, score, projection_sha256=args.sha256)
    with args.output.open("x", encoding="utf-8") as stream:
        json.dump(table, stream, ensure_ascii=False, indent=2, allow_nan=False)
    print(
        json.dumps(
            {
                "pairs": len(data["pairs"]),
                "versions": [v["version"] for v in table["rerankers"].values()],
            }
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
