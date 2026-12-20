# ADR-0002: Baseline reranker (Variant B) inside Retrieval Service

- Status: **PROPOSED**. Wired into the search route since 2026-12-19, **disabled by default**.
- Date: 2026-12-16
- Amends: [ADR-0001](0001-standalone-retrieval-service.md), section "Decision" ("MVP excludes reranking")
- Decision owners: Retrieval owner, Document owner (member 03), Chat owner (member 04)

## Context

ADR-0001 gives Retrieval Service ownership of "deterministic selection/ranking" and a "future reranker", while excluding reranking from the MVP. Chat evaluation (`services/chat-service/app/evaluation/ports.py`, `RerankerPort`) reports Variants B and C as `not_run (reranker unavailable)`. The BRD describes the flow Document retrieval -> evidence gate / optional reranker -> LLM.

As of main `4b09c23`, Document Service (Java 21, Spring Boot 3.5) has chunking but no embedding, vector index or vector-search endpoint, and the Retrieval <-> Document wire format is provisional. The member-03 Document work in progress must not be disturbed.

The synthetic evaluation set (`synthetic-se-v0.1`) has Vietnamese queries over an English corpus, so the reranker must be multilingual / cross-lingual.

## Decision

1. The reranker lives in **Retrieval Service (Python)**, in-process, behind a `Reranker` interface (`app/retrieval/reranker.py`). It is not placed in Document Service and does not change any Document code or the Retrieval <-> Document contract.
2. It reorders only the already-validated, de-duplicated, ACL-filtered candidates that Document returned. It never adds, fetches or widens candidates. Output must be an exact permutation of the input; anything else is rejected as `RERANKER_INVALID_OUTPUT`.
3. Baseline model: a multilingual cross-encoder loaded with `sentence-transformers` (default id `BAAI/bge-reranker-v2-m3`). Model id, pinned revision, reranker version, timeout, candidate limit, max sequence length, batch size and device are environment settings (`RETRIEVAL_RERANKER_*`). The default timeout is 4 s because the model runs on CPU (offline p95 about 3.3 s on the synthetic test split); lower it once a GPU or a smaller model is used. When B is wired into the search route, the reranker must also respect the remaining request budget (`RETRIEVAL_TOTAL_TIMEOUT_SECONDS`). The ML dependency is an optional extra (`reranker`), so the default install and Variant A are unchanged.
4. `RETRIEVAL_RERANKER_ENABLED` defaults to `false`. While it is `false` the route rejects `pipeline_variant: B` with 422, as before the wiring. When it is `true`, a caller asks for B per request; A keeps its order and its response shape either way.
   - B reranks every de-duplicated candidate Document returned and then takes `final_k`.
   - B may use only the budget left after Document and before the Tenant re-check. Running out is a `RERANKER_TIMEOUT` degradation, not a 504.
   - B responses add `reranker_version`, `reranker_applied`, `reranker_degraded` and `degraded_reason`.
   - The model loads on the first B request, so requests that arrive while it loads are degraded.
5. Ties are broken by the stable candidate key, never by response position alone (ADR-0001). Raw reranker scores are not compared with retrieval scores or across model versions.
6. Failure semantics for Variant B (decided by Tam, 2026-12-16): a reranker timeout, load failure, invalid output or rejected input does **not** fail the request. `rerank_or_fallback` keeps the Variant A (provider) order of the same authorized candidates and returns `reranker_applied=false`, `reranker_degraded=true` and the error code (`RERANKER_TIMEOUT`, `RERANKER_UNAVAILABLE`, `RERANKER_INVALID_OUTPUT`, `RERANKER_INPUT_REJECTED`). Each degradation logs a `reranker_degraded` event (no query or passage text) and increments `retrieval_reranker_requests{outcome="degraded",error_code=...}`. The response exposes the flag so a degraded result is never presented as reranked. Access is unaffected because the evidence set is identical to A's.

## Evaluation

`evaluation/reranking` runs A and B over the same split of `synthetic-se-v0.1` and reports Recall@K, MRR@K, nDCG@K, Hit@K and reranker latency. Until Document exposes real dense search, A is the existing seeded synthetic order (`seeded_eligible`), which does **not** model vector similarity. Those numbers show whether the reranker can order the authorized pool by relevance; they are not a B-versus-dense-A claim and must be re-run once a real dense source exists.

## Dependencies still open

- Document: embedding, vector index and `/internal/v1/documents/vector-search` (prompts D05/D06/09) and a finalized wire format, for live end-to-end use.
- Chat owner: Chat still sends `pipeline_variant: A` only. Using B needs a Chat change that reads the added fields, plus the Chat-side adapter for `RerankerPort`.
- Platform: whether the model runs on CPU in the Retrieval container or needs a separate GPU inference service (`/internal/v1/reranker/rank` in `contracts/openapi/retrieval-evidence.yaml` remains a proposal).
- Variant C (fine-tuned) waits for dataset v1 with confirmed usage rights.
