"""Offline dense evaluation on the frozen synthetic-se v0.2 test split only."""

import argparse
import json
import math
import time
from pathlib import Path
from statistics import fmean

from evaluation.dataset.loader import load_dataset
from evaluation.dataset.validator import validate_dataset
from evaluation.metrics import MetricInput, evaluate_ranking
from evaluation.runner.config import RunConfig
from evaluation.runner.planner import index_dataset, plan_cases
from qwen_smoke import MODEL, PREFIX, embed

FINGERPRINT = "64de87496d43dafe847e9d5038ca43a222e3ca71cbd41ddaee6cf8a0b323de5a"
MODES = ("plain", "instruction")


def dataset_cases(path):
    dataset = load_dataset(path)
    if validate_dataset(dataset).dataset_fingerprint != FINGERPRINT:
        raise ValueError("Expected the frozen synthetic-se v0.2 fingerprint")
    indexes = index_dataset(dataset)
    cases = plan_cases(dataset, RunConfig(split="test", suite="quality"), indexes)
    return cases, indexes


def unit(text):
    vector = embed([text])[0]
    norm = math.hypot(*vector)
    if not math.isfinite(norm) or norm == 0:
        raise ValueError("Invalid embedding norm")
    return tuple(value / norm for value in vector)


def rank(query, vectors, eligible):
    scores = {
        key: math.fsum(x * y for x, y in zip(query, vectors[key], strict=True))
        for key in eligible
    }
    return sorted(scores, key=lambda key: (-scores[key], key))[:20]


def metrics(case, indexes, pool, final):
    def score(order, k):
        return evaluate_ranking(
            MetricInput(
                query_id=case.query_id,
                known_corpus_ids=case.known_corpus_ids,
                eligible_corpus_ids=case.eligible_corpus_ids,
                eligibility_complete=case.eligibility_complete,
                relevance_judgments=indexes.qrels_by_query.get(case.query_id, {}),
                ranking=order,
                cutoff=k,
            )
        )

    candidate = score(pool, 20)
    result = score(final[:8], 8)
    return {
        "recall20": candidate.recall_at_k.value,
        "mrr8": result.reciprocal_rank_at_k.value,
        "ndcg8": result.ndcg_at_k.value,
    }


def summary(rows):
    quality = [row for row in rows if row["answerable"]]
    times = sorted(value for row in rows for value in row["latency_ms"])
    return {
        "queries": len(rows),
        "answerable": len(quality),
        **{
            key: fmean(row[key] for row in quality)
            for key in ("recall20", "mrr8", "ndcg8")
        },
        "samples": len(times),
        "p50_ms": times[math.ceil(len(times) * 0.50) - 1],
        "p95_ms": times[math.ceil(len(times) * 0.95) - 1],
    }


def summarize(rows):
    return {
        mode: {
            "test": summary(list(group.values())),
            "human": summary(
                [row for key, row in group.items() if key.startswith("vi-")]
            ),
        }
        for mode, group in rows.items()
    }


def run(path):
    cases, indexes = dataset_cases(path)
    vectors = {
        key: unit(item.text) for key, item in sorted(indexes.corpus_by_id.items())
    }
    print(f"Embedded {len(vectors)} corpus chunks", flush=True)
    for prefix in ("", PREFIX):
        unit(prefix + "What is a test?")
    rows = {mode: {} for mode in MODES}
    for repeat in range(2):
        for i, case in enumerate(cases):
            # Alternate first position and reverse it on the second pass.
            for mode in MODES if (i + repeat) % 2 == 0 else MODES[::-1]:
                text = (PREFIX if mode == "instruction" else "") + case.query.query
                start = time.perf_counter()
                pool = rank(unit(text), vectors, case.eligible_corpus_ids)
                elapsed = (time.perf_counter() - start) * 1000
                group = rows[mode]
                if repeat == 0:
                    group[case.query_id] = {
                        "answerable": case.answerability == "answerable",
                        "pool": pool,
                        "latency_ms": [],
                        **metrics(case, indexes, pool, pool),
                    }
                row = group[case.query_id]
                if row["pool"] != pool:
                    raise RuntimeError("Repeated ranking changed")
                row["latency_ms"].append(elapsed)
    return {
        "dataset_fingerprint": FINGERPRINT,
        "model": MODEL,
        "instruction": PREFIX,
        "index_version": "qwen3e-0.6b-1024-v1",
        "summary": summarize(rows),
        "queries": rows,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("dataset", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    report = run(args.dataset)
    with args.output.open("x", encoding="utf-8") as output:
        json.dump(report, output, indent=2, allow_nan=False)
    print(json.dumps(report["summary"], indent=2))
