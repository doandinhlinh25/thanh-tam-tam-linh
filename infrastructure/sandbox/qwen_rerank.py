"""Offline Variant B with the exact, ACL-filtered pools saved by qwen_eval.py."""

import argparse
import asyncio
import json
from pathlib import Path

from app.retrieval.reranker import (
    CrossEncoderPairScorer,
    CrossEncoderReranker,
    RerankPassage,
)
from qwen_eval import (
    FINGERPRINT,
    MODEL,
    MODES,
    PREFIX,
    dataset_cases,
    metrics,
    summarize,
)

RERANKER = "BAAI/bge-reranker-v2-m3"
REVISION = "953dc6f6f85a1b2dbfca4c34a2796e7dde08d41e"


def checked_pool(case, row):
    pool = row["pool"]
    eligible = set(case.eligible_corpus_ids)
    if (
        not isinstance(pool, list)
        or len(pool) != min(20, len(eligible))
        or len(set(pool)) != len(pool)
        or not set(pool) <= eligible
    ):
        raise ValueError("Invalid candidate pool")
    return pool


async def compare(path, report):
    if (
        report["dataset_fingerprint"] != FINGERPRINT
        or report["model"] != MODEL
        or report["instruction"] != PREFIX
        or report["index_version"] != "qwen3e-0.6b-1024-v1"
    ):
        raise ValueError("Unexpected Variant A run")
    cases, indexes = dataset_cases(path)
    pools = {
        (case.query_id, mode): checked_pool(
            case, report["queries"][mode][case.query_id]
        )
        for case in cases
        for mode in MODES
    }
    scorer = CrossEncoderPairScorer(
        RERANKER, revision=REVISION, max_length=512, batch_size=10, device="cpu"
    )
    scorer.load()
    reranker = CrossEncoderReranker(
        scorer, version="rerank-b-baseline-v1", timeout_seconds=120, max_candidates=20
    )
    rows = {mode: {} for mode in MODES}
    try:
        await reranker.rerank(
            "What is a test?", [RerankPassage("warmup", "A test checks behavior.")]
        )
        for i, case in enumerate(cases):
            for mode in MODES if i % 2 == 0 else MODES[::-1]:
                pool = pools[case.query_id, mode]
                passages = [
                    RerankPassage(key, indexes.corpus_by_id[key].text) for key in pool
                ]
                outcome = await reranker.rerank(case.query.query, passages)
                order = [item.passage_id for item in outcome.ranked]
                if sorted(pool) != sorted(order):
                    raise RuntimeError("Reranker changed the authorized candidate pool")
                rows[mode][case.query_id] = {
                    "answerable": case.answerability == "answerable",
                    "pool": pool,
                    "order": order,
                    "latency_ms": [outcome.latency_ms],
                    **metrics(case, indexes, pool, order),
                }
    finally:
        reranker.close()
    return {
        "dataset_fingerprint": FINGERPRINT,
        "model": MODEL,
        "reranker": RERANKER + "@" + REVISION,
        "latency_scope": "reranking only",
        "summary": summarize(rows),
        "queries": rows,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("dataset", type=Path)
    parser.add_argument("dense", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    result = asyncio.run(
        compare(args.dataset, json.loads(args.dense.read_text(encoding="utf-8")))
    )
    with args.output.open("x", encoding="utf-8") as output:
        json.dump(result, output, indent=2, allow_nan=False)
    print(json.dumps(result["summary"], indent=2))
