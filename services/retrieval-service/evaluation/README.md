# Offline Retrieval evaluation

This directory contains synthetic offline dataset specification and draft ground truth. It is not a service, production contract, live evaluation runner, or quality result. No production student, teacher, tenant, user query, document, credential, cookie, or delegation proof is included.

Dataset: evaluation/datasets/synthetic-se-v0.1. Validate from services/retrieval-service:

    uv run --locked --no-sync python -m evaluation.dataset.validator --dataset evaluation/datasets/synthetic-se-v0.1

Run focused tests:

    uv run --locked --no-sync pytest tests/evaluation -q

JSONL uses UTF-8, one strict JSON object per line; blank lines are invalid. The loader reads fixed expected filenames only, rejects symlinks, performs no network access, and does not repair data.

All qrels are synthetic-author draft data. Human review is pending. Structural validation checks schema, hashes, and internal consistency; it does not establish semantic truth or benchmark acceptance. To revise data, review annotations, increment the dataset version under dataset-specification.md, explicitly recalculate hashes/fingerprint, and rerun validation. Validation never rewrites data.

## Vietnamese review set

`review/vi-queries.jsonl` contains proposed paraphrases outside the frozen dataset.
Each parent identifies the source group, split and canonical actor context.
Keep paraphrases in that same split. Review answerability and each judgment
independently with Thanh Tâm, including relevant but forbidden chunks.
Do not inherit parent labels or treat the candidates as scored examples.
After approval, create a new dataset version with its own qrels, authorization
cases, hashes and fingerprint. Check the review set with
`python -m pytest tests/evaluation/test_vi_review.py -q`.

## Synthetic checks

From the service directory, supply separate new absolute output paths outside
the repository. The combined run uses test queries for quality and the full
authorization suite. The diagnostic run deliberately injects invalid candidates.

    python -m evaluation.cli run --dataset evaluation/datasets/synthetic-se-v0.1 --split test --output-dir <absolute-path>
    python -m evaluation.cli run --dataset evaluation/datasets/synthetic-se-v0.1 --suite diagnostic --profile scripted_edge_cases --output-dir <another-absolute-path>

The seeded order exercises ranking metrics and ACL diagnostics. Measure retrieval
latency separately once a live index is available.

## Offline metrics engine

`evaluation.metrics.evaluate_ranking(MetricInput(...))` is the validated public entry point for per-query Recall@K, Precision@K, Reciprocal Rank@K, nDCG@K, Hit@K, and judgment coverage diagnostics. `arithmetic_mean(values)` is a pure arithmetic helper; it does not select query cohorts or handle failed records. Metric behavior and undefined reasons are documented in `evaluation/docs/metric-semantics.md`.

Minimal usage:

```python
from evaluation.metrics import MetricInput, evaluate_ranking

result = evaluate_ranking(
    MetricInput(
        query_id="example-q1",
        known_corpus_ids=("chunk-a", "chunk-b"),
        eligible_corpus_ids=("chunk-a", "chunk-b"),
        eligibility_complete=True,
        relevance_judgments={"chunk-a": 3, "chunk-b": 0},
        ranking=("chunk-a", "chunk-b"),
        cutoff=2,
    )
)
```

Run evaluation tests without mutating pytest's cache:

```powershell
.\.venv\Scripts\python.exe -m pytest -p no:cacheprovider tests/evaluation -q
```

The metrics library requires complete eligibility input from its caller. The
offline runner aggregates the resulting metrics across synthetic cases. Neither
component authorizes live users or calls production services.

## Offline reranker A/B (Variant B baseline)

`evaluation/reranking` compares Variant A order with the baseline reranker on the same quality queries and the same authorized candidate pools ([ADR-0002](../../../docs/architecture/adr/0002-reranker-variant-b.md)). Variant A here is the synthetic `seeded_eligible` order, which does not model vector similarity, so the result measures whether the reranker orders the authorized pool by relevance. It is not a B-versus-dense-A result; re-run it once Document exposes real dense search.

Needs the optional extra and access to the model weights:

    uv sync --locked --extra dev --extra reranker
    uv run --no-sync python -m evaluation.reranking.cli --dataset evaluation/datasets/synthetic-se-v0.1 --output-dir <new-dir> --split test

It writes `report.json` and `report.md` with Recall/Precision/MRR/nDCG/Hit at `final_k` for A and B and reranker latency p50/p95/max. Tests use a fixture scorer and need no model.
