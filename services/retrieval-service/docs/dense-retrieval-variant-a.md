# Dense Retrieval Variant A — Isolated algorithm

## Status and ownership

The Variant A algorithm is implemented as an isolated Retrieval Service component. It is not wired into the FastAPI search route, application startup, or readiness checks. Production retrieval remains blocked pending an approved Document provider contract, actor delegation/current authorization verification, and deployment security gates.

Document owns ingestion, extraction, chunking, document lifecycle, embeddings, query embedding, vector indexing, dense similarity search, and ACL filtering. Retrieval only consumes a normalized, ACL-filtered candidate result through the DocumentProvider abstraction. It does not calculate embeddings or similarity and does not connect to a database or vector index. Candidate metadata checks are defense in depth; they do not replace Document ACL enforcement.

Chat owns the evidence sufficiency decision, grounded prompt and generation, citation validation, and immutable evidence snapshot persistence. Retrieval returns a successful empty result when the provider returns a valid empty result. Empty evidence is not converted to an INSUFFICIENT_EVIDENCE error; the sufficiency gate belongs to Chat.

## Orchestration sequence

RetrievalService.search:

1. Re-checks the request supported scope/action/variant and configured K/query bounds.
2. Requires a VerifiedActorContext and compares tenant, course, actor and action with the request. Mismatch is denied before provider invocation.
3. Builds the existing DocumentSearchInput, passing the raw query and candidate_k.
4. Calls the injected DocumentProvider exactly once. It does not construct or close the provider, retry, increase K, or issue a fill request.
5. Validates the complete normalized provider response, including every candidate.
6. Deduplicates by canonical source identity; conflicting duplicate provenance rejects the whole result.
7. Keeps the provider sequence and selects the first final_k unique candidates.
8. Generates request-scoped evidence IDs and maps source provenance into the existing Retrieval response DTO with contiguous final ranks.

The provider list order is the provisional ordering authority for Variant A. Provider rank remains informational and is not used to reorder candidates. Retrieval scores are preserved as supplied: score direction/scale is not confirmed or calibrated, and no threshold, normalization, score fusion, reranker, hybrid search, or query expansion is applied.

## Candidate validation

The provider result must be the normalized DocumentSearchResult; its request ID must match; index and embedding model versions must be nonblank; the candidate collection must be a tuple with no more than requested candidate_k entries. Each candidate must be the normalized DocumentCandidateResult and have nonblank source IDs/name/text, positive non-boolean document version/page numbers/provider rank, a valid page range, finite numeric score, and tenant/course equal to the verified actor context.

The complete candidate set is checked before deduplication or final-K selection. Invalid provider data maps to 502 UPSTREAM_INVALID_RESPONSE; no partial evidence is returned and error responses do not include candidate content. DocumentClient already validates the wire schema. Retrieval repeats only the normalized-result invariants needed at its business boundary.

## Canonical identity and duplicate policy

Canonical candidate identity is the exact tuple:

(tenant_id, course_id, document_id, document_version, chunk_id)

Identifiers are opaque and are not lowercased, trimmed or otherwise normalized. This identity assumes a chunk ID is stable within a document version; the assumption remains provisional and needs Document owner confirmation. Different document IDs or versions are separate identities even when chunk_id matches. Mixed-version lifecycle validity remains Document's responsibility.

The algorithm uses a hash map and preserves provider order. The first occurrence is kept. Later occurrences with the same identity are removed only if immutable provenance/content match exactly: document name, page range, and text. Different provider rank or retrieval score is ranking metadata, not a conflict; all metadata from the first occurrence is retained. Different page/name/text for one identity raises 502 UPSTREAM_INVALID_RESPONSE, even when the conflict lies after the final-K boundary. No input list or candidate is mutated.

Page range and text are not identity components. Page range is separately bound into the evidence ID and participates in conflict checking. No text similarity or document display name is used to infer identity.

## Final K and provenance mapping

After full validation and deduplication, selection is unique_candidates[:final_k]. The output length is at most final K and at most the number of unique candidates. Short and empty results are not padded, and no second provider call is made. The final output rank is assigned from 1 in selected provider order. Document rank is not reused. Document ID/version, chunk ID, name, page range, text and score are preserved exactly according to the existing response DTO; tenant/course are verified before mapping and are not exposed because the response contract does not include them.

## Evidence ID

Format: ev1_<64 lowercase hex characters>. The digest is SHA-256 of UTF-8 canonical JSON with sorted keys, compact separators, ensure_ascii=False, and allow_nan=False. The evidence-id-v1 object binds request ID, verified tenant/course, document ID/version, chunk ID, page range, and result index version. It intentionally excludes provider rank, final rank, score, document name, text, query, embedding version, and credentials.

The canonicalization policy does not normalize Unicode opaque identifiers. ev1 versions the identifier serialization scheme; it is not an embedding/index version. IDs are deterministic across calls/processes and independent of ranking position. An in-result uniqueness map rejects a digest collision that maps to a different canonical candidate identity as 500 INTERNAL_ERROR.

Evidence IDs are identifiers, not authorization credentials or content-integrity signatures. Chat must persist the evidence snapshot it used; recomputing an ID does not prove the text has not changed.

## Version dimensions, errors, and complexity

`retriever_version` is Retrieval-owned and currently `dense-a-v1`; it identifies the ranking/pipeline algorithm, not the API or service release. The API version is defined by the Retrieval OpenAPI path/contract. The service release is independent package/deployment metadata. `index_version` and `embedding_model_version` are copied from Document and describe its index and embedding model. The `ev1_` prefix versions evidence identity serialization, not the retrieval algorithm. Security hardening that does not change Variant A ranking does not require an algorithm version bump. Document version semantics remain subject to provider-owner confirmation.

Provider timeout/unavailability/authorization/invalid-response errors propagate without retry or conversion to empty evidence. Cancellation is not caught by the orchestrator. Unexpected exceptions remain subject to the existing application-level sanitized error boundary when runtime integration is approved.

Let N be the provider candidate count and K the selected count:

- Whole-result candidate validation: O(N) item visits, plus cost proportional to candidate text/provenance lengths.
- Hash-based deduplication: O(N) average-time identity lookup, with exact provenance comparisons proportional to compared field lengths.
- Top-K selection: O(K) output copying by sequence slicing; no sort is performed.
- Evidence generation: O(K) identifiers, plus canonical serialization/digest cost proportional to serialized identity metadata.
- Additional storage: O(N + K) identity/output storage.

No benchmark or retrieval-quality claim is made from synthetic fixtures. Quality evaluation requires a representative labeled retrieval dataset and metrics such as Recall@K, MRR and nDCG@K.

## Tests and limitations

Unit tests cover validation, identity, order-preserving deduplication, conflict rejection, evidence canonicalization/mapping, orchestration, errors and cancellation. Isolated component integration tests use the real DocumentHttpClient with HTTPX MockTransport; they do not call a real Document, Tenant/Auth, vector index, or network runtime and are not runtime E2E tests.

Still provisional / provider not verified:

- Document endpoint, schema, ACL and lifecycle guarantees.
- Provider rank/order and score direction/scale.
- Chunk identity stability and mixed-version semantics.
- Index/model version meaning and current actor delegation.
- Application request-body limit is implemented and tested; RET-REV02-02 remains an OPEN deployment gate for ingress/server controls before network exposure.
- Inbound Chat-to-Retrieval token configuration and parser share the service token68 policy.
- Document response encoding is identity-only at the adapter boundary; the provider owner has not approved that provisional policy. Injected-client destination policy remains deferred to future wiring.
