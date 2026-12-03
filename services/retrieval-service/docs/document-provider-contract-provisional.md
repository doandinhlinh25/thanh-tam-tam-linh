# Document Vector Search Provider Contract — Provisional

**Status: PROVISIONAL — NOT OWNER APPROVED.** This document describes the Retrieval consumer's current adapter assumptions only. It is not an OpenAPI provider contract, does not establish a Document runtime endpoint, and does not replace the contract owned by Document Service.

## Ownership and current evidence

The approved architecture assigns upload, extraction, chunking, embeddings, vector indexing/search, lifecycle filtering, and current ACL enforcement to Document Service. Retrieval may call a versioned internal API and must not access Document storage directly.

The repository's existing `contracts/openapi/document.v1.yaml` contains a proposed `/internal/v1/retrieval/search` operation (camelCase request fields) and candidate fields including `evidenceId`, but not the tenant/course binding or provider rank required by this adapter. The endpoint ownership, request shape, and candidate schema therefore differ from the proposal below. That existing contract is not changed here and must be reconciled by the Document owner. The actual Document source tree currently has upload/auth code; this file does not claim a vector-search runtime exists.

## Proposed operation and request

```http
POST /internal/v1/documents/vector-search
Authorization: Bearer <Retrieval-to-Document credential>
Content-Type: application/json
Accept: application/json
Accept-Encoding: identity
```

Example body:

```json
{
  "requestId": "req-123",
  "scope": "course_only",
  "tenantId": "tenant-001",
  "courseId": "course-001",
  "actorUserId": "user-001",
  "action": "chat:ask",
  "query": "Explain software architecture",
  "candidateK": 20,
  "expectedIndexVersion": "index-v1"
}
```

`requestId`, `scope`, `tenantId`, `courseId`, `actorUserId`, `action`, `query`, and `candidateK` are required in the proposed wire DTO. `expectedIndexVersion` is optional. If no expected version is provided, Retrieval omits the field; it does not send JSON null. If present, it must be a non-empty string and Document should reject a mismatch with a typed failure. Query vector generation remains Document-owned; Retrieval sends raw query text.

`scope` is fixed to `course_only` and `action` to `chat:ask`. Actor fields are populated exclusively from a request-local `DelegatedVerifiedActorContext` returned by the Tenant authority verifier. The same opaque `X-Actor-Delegation` reference is forwarded separately from the Retrieval-to-Document bearer credential. The Retrieval adapter and local synthetic tests do not prove that Document authenticates this proof or enforces current actor/course/document ACLs. Document must verify its caller and current actor/course access and ACL-prefilter results before responding. This endpoint and proof transport remain provisional and are not approved by Document.

The outbound bearer credential is Retrieval-to-Document-specific. No inbound Chat service authorization header, browser cookie, CSRF value, arbitrary header, final K, pipeline variant, or caller-controlled URL is forwarded. The delegation reference is a narrowly named, explicit transport value and is neither logged nor persisted by Retrieval.

## Proposed success response

```json
{
  "successful": true,
  "data": {
    "requestId": "req-123",
    "indexVersion": "index-v1",
    "embeddingModelVersion": "embedding-v1",
    "candidates": [
      {
        "tenantId": "tenant-001",
        "courseId": "course-001",
        "chunkId": "chunk-001",
        "documentId": "document-001",
        "documentVersion": 1,
        "documentName": "lecture-04.pdf",
        "pageFrom": 4,
        "pageTo": 5,
        "text": "Software architecture defines the fundamental structure of a system.",
        "retrievalScore": 0.83,
        "rank": 1
      }
    ]
  },
  "error": null
}
```

The adapter requires a success envelope, echoed request ID, index/model versions, and a candidate array. Every candidate must include tenant/course binding, stable source IDs, document version/name, inclusive one-based page range, non-empty text, finite numeric score, and positive provider rank. Candidate order, score, and rank are preserved. The adapter does not generate evidence IDs, sort, deduplicate, threshold, or rerank.

All provider DTOs currently reject unknown fields (`extra=forbid`). This is intentionally strict for security/provenance fields and is itself provisional; the Document owner must agree on additive-field compatibility before deployment.

An empty `candidates` array with the valid success envelope means a successful search with no matching authorized candidates. It is never used to represent a timeout, denial, malformed response, or provider outage.

## Proposed failure behavior

Failure envelope shape follows the repository common failure envelope:

```json
{
  "successful": false,
  "data": null,
  "error": {
    "errorCode": "ACCESS_DENIED",
    "errorMessage": "Access denied.",
    "fieldErrors": {}
  }
}
```

The adapter ignores upstream messages and bodies when mapping errors. It maps HTTP 403 to `ACCESS_DENIED` only if the complete provisional failure envelope is valid and its code is exactly `ACCESS_DENIED`; every other 403 (including ambiguous/provider-specific codes) maps to 502 `UPSTREAM_INVALID_RESPONSE`. Upstream 401 never becomes caller 401. HTTP 429/503 and transport availability failures map to 503 `DEPENDENCY_UNAVAILABLE`; HTTP 408/504 and phase/overall timeouts map to 504 `UPSTREAM_TIMEOUT`. Other statuses, redirects, oversized bodies, and malformed JSON/envelopes map to 502 `UPSTREAM_INVALID_RESPONSE`.

These status/code semantics require provider-owner confirmation. The adapter performs no automatic retries and does not follow redirects.

## Operational assumptions

**Response encoding policy: PROVISIONAL — NOT OWNER APPROVED.** Retrieval sends `Accept-Encoding: identity` and accepts an absent `Content-Encoding` or one explicit `identity` value. It rejects compressed, unknown, repeated, combined, empty or ambiguous encodings before reading response bytes; it does not automatically decompress provider responses. The configured response byte cap counts raw streamed bytes; Content-Length is only an early hint, and actual raw bytes are bounded before JSON parsing. This does not bound bytes already materialized by the HTTP transport or JSON object overhead. Document owner 03 must confirm this policy.

Provisional defaults are connect 2 s, read 5 s, write 2 s, pool 1 s, overall 8 s, 20 maximum connections, 10 keepalive connections, and 2 MiB maximum raw response body. These are not benchmarked SLAs. HTTPX phase timeouts do not replace the overall deadline. The body limit is checked using Content-Length only as an early hint and then against streamed raw bytes; response streams close on early rejection. This limit protects Retrieval from Document responses and does not resolve the separate inbound request-body deployment gate RET-REV02-02.

## Questions for Document owner (member 03)

Before provider verification or runtime integration, confirm:

1. Endpoint path, method, API version, and ownership.
2. Request/response casing, fields, success/error envelope, and null/omission rules.
3. Whether raw query or a vector is accepted, and that Document owns query embedding.
4. Caller service authentication and the separately verifiable actor-delegation mechanism.
5. Current tenant/course/document authorization and ACL prefilter semantics.
6. Tenant/course candidate binding and request ID echo.
7. Stable chunk identity, document version type, page numbering, and source metadata.
8. Provider rank/order stability and duplicate identity behavior.
9. Score direction/range/model semantics; no common range or threshold is assumed here.
10. Index/model version semantics and `expectedIndexVersion` mismatch behavior.
11. READY/published/deleted/version lifecycle filtering.
12. Empty result and exact authorization/error codes/statuses.
13. Timeout/SLA, cancellation, rate limits, and retry/idempotency policy.
14. Candidate count, response size, compression, and content-type limits.
15. Provider-side contract tests and how they will verify the consumer's provisional DTOs.

## Verification status

- Adapter behavior: synthetic HTTPX MockTransport tests only.
- Component ASGI flow: synthetic Tenant and Document HTTP fixtures only; no production provider was called.
- Consumer-side contract tests: validate the Retrieval adapter's own provisional request/response DTOs.
- Provider verification: **NOT TESTED**; no Document implementation was called.
- Live Chat-to-Retrieval proof issuance/forwarding and Document current-ACL enforcement: **NOT VERIFIED**; the available Chat client source does not supply the required proof header/service bearer.
- Production readiness requires all fixed service credentials and configured dependencies. Even if configured, this provisional Document contract is not evidence of owner-approved authorization enforcement.
- Production behavior remains fail-closed when required configuration or authority/provider capabilities are absent.
