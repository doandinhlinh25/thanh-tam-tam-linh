# ADR-0001: Standalone Retrieval Service

- Status: Architecture **APPROVED**; Document search contract **SETTLED 2026-12-19** (amendment below); actor delegation **UNRESOLVED**; runtime integration **BLOCKED**.
- Date: 2026-11-24
- Decision owners: Retrieval owner, Chat owner, Document owner (member 03), Tenant/Auth owner
- Baseline reviewed: branch Linh, commit fa481e1abad589512f52ad58c44977eac2a8496b
- Related contract: contracts/openapi/retrieval.v1.yaml

## Context

Thanh Tâm is a multi-tenant SaaS using service-owned data boundaries. Chat is implemented as a FastAPI/Python service and has a retrieval adapter and evidence processing code, but the reviewed Linh baseline has no standalone Retrieval Service. Document is Spring Boot/Java and its README describes document upload; the Document vector-search runtime has not been verified.

The repository contains two retrieval-related OpenAPI drafts with different ownership and casing. contracts/openapi/document.v1.yaml describes POST /internal/v1/retrieval/search with camelCase fields as a Document operation. contracts/openapi/retrieval-evidence.yaml describes a Chat-facing /internal/v1/retrieval/search with snake_case request fields and also includes reranker routes. Neither draft establishes a running provider. The existing Chat retrieval adapter uses a camelCase DTO. These contracts require reconciliation before runtime integration; this ADR does not modify either existing contract.

The team has approved independent Retrieval ownership to enable retrieval orchestration and future ranking work to evolve without moving Document data ownership or Chat answer-generation responsibilities.

The BRD/SAD V4.0 PDF is a target-state design document, not proof of deployed functionality. It calls Dense Variant A the MVP, but explicitly says the illustrated 1024 vector dimension must match the selected model and that the vector capability/deployment must be verified (PDF pp. 30-31). The PDF also requires tenant/course ACL pre-filtering at retrieval, tenant-isolation tests, and safe logging (pp. 30, 36-38).

## Decision

Create a standalone Retrieval Service implemented with Python and FastAPI.

For the MVP the service is stateless and has no database, cache, or vector index of its own. It supports only course_only and Dense Retrieval Variant A. Candidate K defaults to 20 and final K defaults to 8; both are configurable and subject to server-enforced hard bounds. Callers may omit either K field; Retrieval resolves omission from server configuration before validation. Explicit null is invalid. Runtime must enforce 1 <= final_k <= candidate_k <= configured_max <= 100 without silently clamping. The proposed OpenAPI cap of 100 and query length of 4000 characters are provisional guardrails, not approved operational limits.

MVP excludes reranking, hybrid retrieval, fine-tuning, personal-only retrieval, and combined retrieval. Retrieval must not access Document or Tenant databases directly and must not cache candidates, chunk text, or ACL decisions.

## Ownership and data boundaries

| Owner | Responsibilities |
| --- | --- |
| Document Service | Upload, text extraction, chunking, chunk metadata, ingestion/query embeddings, vector index/search, document lifecycle, current authorization check, and ACL pre-filter before returning candidates. |
| Retrieval Service | Query orchestration, Document API client, upstream candidate validation, duplicate handling, deterministic selection/ranking, final Top-K, evidence ID mapping, and retrieval telemetry. It does not own source documents or authorization policy. |
| Chat Service | Public chat API, user authentication/authorization, conversation persistence, evidence sufficiency gate, grounded prompt, LLM generation, and server-side citation validation against the evidence snapshot. |
| Tenant/Auth | Identity, tenant membership, and authorization policy/source used by Document to check current actor/course permissions. |

Database-per-Service is preserved: Retrieval calls versioned service APIs and does not read or write Document/Tenant databases. Retrieval does not become an ACL authority; Document remains the enforcement point for document-level pre-filtering.

## Proposed flow and trust boundaries

Client
  -> [public boundary] Chat Service
       authenticate user and authorize chat:ask
       -> [service boundary: Chat credential + separately verified actor context] Retrieval Service
            -> [service boundary: Retrieval credential + actor context that Document can verify]
                 Document Service
                   verify caller and current actor/course authorization
                   ACL pre-filter, embed query, dense vector search
                   return authorized candidates and source provenance
            validate candidate response, preserve provenance, select final K
       -> evidence snapshot
  -> Chat evidence gate, grounded LLM, citation validation, response

The Chat-facing API is internal-only and must not be exposed through the public gateway. Service bearer authentication identifies the calling service only. tenant_id, course_id, and actor_user_id in JSON do not prove actor authorization. The actor delegation mechanism is unresolved. A signed delegation token or an authorization exchange are options for the owners to evaluate; this ADR does not select an issuer, audience, signing algorithm, claims, token lifetime, or wire format. Until the owners agree on a verifiable mechanism and Document enforces it, runtime integration is blocked and the endpoint must fail closed.

Each service persists only data it owns. Retrieval is stateless in this MVP; it does not persist request evidence mappings or copy ACL state.

## API decision

The new Retrieval-owned Chat-facing operation is POST /internal/v1/retrieval/search, described by contracts/openapi/retrieval.v1.yaml and using snake_case. That file is the intended source of truth for this interface, subject to review.

Document's provider API is a separate interface owned and specified by the Document Service. POST /internal/v1/documents/vector-search is only a proposed route for coordination; it is not declared by this ADR or OpenAPI as implemented or approved. Retrieval will adapt Chat-facing snake_case to the provider's agreed contract. The existing Document contract's /internal/v1/retrieval/search route conflicts in ownership and must be reconciled by its owner before integration. No legacy contract is changed here.

**Amendment, 2026-12-19:** Tam, with authority delegated by the Document owner, settled the interface. Document owns POST /internal/v1/documents/vector-search, described in contracts/openapi/document.v1.yaml, and the conflicting /internal/v1/retrieval/search entry is removed from that file. Retrieval generates evidence IDs. The decisions are listed in docs/architecture/document-contract-v1.md. Document has no runtime for this route yet.

## Candidate and evidence policy

Document returns candidates only after tenant/course/document authorization and lifecycle filtering. Its provider response must bind every candidate to the requested tenant and course through explicit metadata or an equivalent verifiable response binding; Retrieval validates that binding before it strips internal scope fields from the Chat-facing response. Retrieval also validates required identifiers and provenance, page ranges, score finiteness, and request scope. A tenant/course/provenance mismatch or malformed security-relevant candidate fails the whole request closed; it is not silently discarded. Duplicate source identities with conflicting provenance also fail closed. Identical duplicates may be collapsed according to stable source identity once the provider contract defines that identity.

Until Document confirms score scale and direction, Retrieval preserves Document order and does not compare or threshold scores. Stable provider ordering and tie behavior must be specified; any tie-break must use stable source identity, never response position alone. It does not hard-code the Chat pipeline's current 0.65 threshold. Retrieval assigns final rank after selection. Evidence IDs identify candidates in the response/snapshot, remain mapped to stable source provenance, do not depend on ranking position, and are not authorization credentials. Chat accepts citations only from its server-side evidence snapshot.

A valid search with no authorized matching candidates returns HTTP 200 with candidates: []. If the actor-verification mechanism is not configured or unavailable, Retrieval returns 503 ACTOR_VERIFICATION_UNAVAILABLE; it does not call Document or return empty candidates. A missing/invalid caller credential returns 401 SERVICE_UNAUTHENTICATED; service-auth configuration unavailable returns a distinct fail-closed 503 SERVICE_AUTH_UNAVAILABLE. A dependency error, timeout, authorization failure, or malformed upstream response remains a non-2xx technical/security error; it is never converted to an empty success or insufficient_evidence.

## Authentication, privacy, and operations

- Use distinct service credentials for Chat -> Retrieval and Retrieval -> Document; validate service identity independently from actor authorization.
- Document checks current actor/course rights and applies ACL pre-filter before returning candidates. Do not cache ACL decisions.
- Fail closed if caller or actor context cannot be verified, or if Tenant/Document authorization dependency fails.
- Do not expose internal API routes through the public gateway.
- Do not log raw queries, candidate/chunk text, bearer/delegation tokens, secrets, or sensitive identity data.
- Carry request correlation and distributed trace context; use bounded metric labels and record safe counts, latency, and error categories.
- Propagate deadline/cancellation. Do not retry POST search unless the provider confirms safe idempotent semantics and a bounded retry fits the remaining deadline.

## Alternatives considered

| Alternative | Benefits | Costs / reasons not selected |
| --- | --- | --- |
| Standalone Retrieval Service (selected) | Independent deployment/scaling and ownership for orchestration, ranking, and future reranker; keeps Document data/index/ACL with Document and generation/citations with Chat. | Adds a network hop, deployment/monitoring surface, and operational burden; depends on stable Document contract and actor delegation. |
| Put retrieval orchestration in Document | Fewer hops and direct access to index implementation; one retrieval-facing endpoint. | Couples ranking/orchestration to Document ingestion/index lifecycle and its Java implementation; reduces independent evolution and scaling. Document remains responsible for ACL, embedding, and vector search regardless. |
| Put all retrieval orchestration in Chat | Fewer services to deploy and reuses current Python client/pipeline code. | Couples retrieval evolution to answer-generation/persistence release cycle; makes future retrieval/reranker ownership and scaling less independent; Chat must not take over Document authorization or storage. |

## Consequences

Positive:
- Retrieval orchestration and future ranking can evolve/scale independently while Document remains the sole owner of vector and document data.
- The Chat-facing contract has one planned owner and can be tested independently.
- Stateless MVP avoids additional persistence, cache invalidation, and cross-service data-copy risks.

Costs and constraints:
- Adds a network hop and a separately operated service.
- Requires Chat -> Retrieval and Retrieval -> Document contract, authentication, timeout, tracing, and failure tests.
- Depends on Document provider API, vector runtime, and current ACL enforcement.
- Depends on an unresolved, verifiable actor delegation/authorization path.
- Existing retrieval contract drafts must be reconciled before enabling runtime traffic.
- Runtime E2E and evaluation are prerequisites to claiming production readiness.

## Status and follow-up

Architecture ownership and service separation: **APPROVED** by the user for RET-01.

Document provider API: **PROVISIONAL**. Document owner must confirm endpoint, schema, score/order semantics, provenance, lifecycle filters, authentication, error mapping, timeout/cancellation, and provider tests.

Actor delegation: **UNRESOLVED**. Tenant/Auth, Document, Chat, and Retrieval owners must agree how Document verifies actor identity and current authorization. Service bearer alone is insufficient.

Runtime integration: **BLOCKED** until provider contract/runtime and actor verification are available. This ADR approves architecture; it does not declare the Retrieval API production-ready.

Reranking: proposed amendment in [ADR-0002](0002-reranker-variant-b.md) (baseline Variant B module and offline evaluation inside Retrieval; runtime wiring not enabled).
