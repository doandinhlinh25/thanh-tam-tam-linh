# Offline reranker A/B report

- Dataset: synthetic-se 0.2.0 (fingerprint `64de87496d43`)
- Split: test, queries: 16, seed: 42
- candidate_k: 20, final_k: 8
- A: synthetic `seeded_eligible` order (does not model vector similarity)
- B: reranker `rerank-b-baseline-v1` over the same pool

| Metric @8 | A | B |
| --- | ---: | ---: |
| recall_at_k | 0.6667 | 0.9583 |
| precision_at_k | 0.1094 | 0.1406 |
| reciprocal_rank_at_k | 0.2437 | 0.6094 |
| ndcg_at_k | 0.3878 | 0.8511 |
| hit_at_k | 0.5000 | 0.7500 |

Rerank latency ms: p50 2192.7979, p95 6616.0379, max 6616.0379.

Means use only queries where the metric is defined (unanswerable queries have no relevant passage). Synthetic, draft qrels; not a production quality claim.
