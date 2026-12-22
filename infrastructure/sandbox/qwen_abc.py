"""Replay the real Qwen A pools against original BGE and the tuned projection."""

import argparse
import json
import math
import time
from pathlib import Path

from qwen_eval import FINGERPRINT, MODEL, MODES, PREFIX, dataset_cases, metrics, summarize
from qwen_rerank import checked_pool

from app.retrieval.tuned import REVISION, TunedScorer

INDEX = "qwen3e-0.6b-1024-v1"
FINAL_K = 8
MS = 1000


def compare(dataset: Path, report: dict, scorer: TunedScorer, digest: str) -> dict:
    """Recompute all metrics and reject incomplete, foreign or unauthorized pools."""
    if (
        report["dataset_fingerprint"],
        report["model"],
        report["instruction"],
        report["index_version"],
    ) != (FINGERPRINT, MODEL, PREFIX, INDEX):
        raise ValueError("Unexpected dense source")
    cases, indexes = dataset_cases(dataset)
    pools = {
        (mode, case.query_id): checked_pool(case, report["queries"][mode][case.query_id])
        for mode in MODES
        for case in cases
    }
    scorer.load()
    encoder = scorer.encoder
    rows = {variant: {mode: {} for mode in MODES} for variant in "ABC"}
    for case in cases:
        query = case.query.query
        pool = pools["plain", case.query_id]
        pairs = [(query, indexes.corpus_by_id[key].text) for key in pool]
        start = time.perf_counter()
        features = encoder.features(pairs)
        b = encoder.head(features).flatten().tolist()
        c = scorer.project(features)
        elapsed = (time.perf_counter() - start) * MS
        if not all(math.isfinite(v) for v in b + c):
            raise ValueError("Invalid scores")
        scores = {"B": dict(zip(pool, b, strict=True)), "C": dict(zip(pool, c, strict=True))}
        for mode in MODES:
            source = pools[mode, case.query_id]
            if set(source) != set(pool):
                raise ValueError("Expected complete identical eligible sets for v0.2")
            for variant in rows:
                order = (
                    source
                    if variant == "A"
                    else sorted(source, key=lambda k: (-scores[variant][k], k))
                )
                rows[variant][mode][case.query_id] = dict(
                    answerable=case.answerability == "answerable",
                    pool=source,
                    order=order,
                    latency_ms=report["queries"][mode][case.query_id]["latency_ms"]
                    if variant == "A"
                    else [elapsed],
                    **metrics(case, indexes, source, order[:FINAL_K]),
                )
    return dict(
        dataset_fingerprint=FINGERPRINT,
        model=MODEL,
        index_version=INDEX,
        revision=REVISION,
        projection_sha256=digest,
        latency_scope="A dense only; B and C share one timed feature pass and both projections",
        summary={v: summarize(data) for v, data in rows.items()},
        queries=rows,
    )


if __name__ == "__main__":
    import torch

    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("dataset", "dense", "base", "head", "output"):
        parser.add_argument(arg, type=Path)
    parser.add_argument("--sha256", required=True)
    parser.add_argument("--threads", type=int, default=4)
    args = parser.parse_args()
    torch.set_num_threads(args.threads)
    result = compare(
        args.dataset,
        json.loads(args.dense.read_text(encoding="utf8")),
        TunedScorer(args.base, args.head, args.sha256),
        args.sha256,
    )
    with args.output.open("x", encoding="utf8") as stream:
        json.dump(result, stream, ensure_ascii=False, indent=2, allow_nan=False)
    print(json.dumps({v: data["plain"]["test"] for v, data in result["summary"].items()}))
