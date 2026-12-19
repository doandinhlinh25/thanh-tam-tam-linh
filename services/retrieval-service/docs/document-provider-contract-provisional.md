# Document Vector Search: Retrieval adapter notes

**Status: wire contract SETTLED on 2026-12-19; Document runtime NOT IMPLEMENTED.** The contract is `contracts/openapi/document.v1.yaml`, with the decisions recorded in `docs/architecture/document-contract-v1.md`. This file describes how the Retrieval adapter applies it.

## Ownership and current evidence

The approved architecture assigns upload, extraction, chunking, embeddings, vector indexing/search, lifecycle filtering, and current ACL enforcement to Document Service. Retrieval may call a versioned internal API and must not access Document storage directly.

The Document source tree has upload, extraction and chunking code, but no embedding, index or vector-search controller. This file does not claim that a vector-search runtime exists.

## Operation and request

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

`requestId`, `scope`, `tenantId`, `courseId`, `actorUserId`, `action`, `query`, and `candidateK` are required. `expectedIndexVersion` is optional. If no expected version is provided, Retrieval omits the field; it does not send JSON null. If present, it must be a non-empty string and Document rejects a mismatch with 409 `INDEX_VERSION_MISMATCH`. Query vector generation remains Document-owned; Retrieval sends raw query text.

`scope` is fixed to `course_only` and `action` to `chat:ask`. Actor fields are populated exclusively from a request-local `DelegatedVerifiedActorContext` returned by the Tenant authority verifier. The same opaque `X-Actor-Delegation` reference is forwarded separately from the Retrieval-to-Document bearer credential. The Retrieval adapter and local synthetic tests do not prove that Document authenticates this proof or enforces current actor/course/document ACLs. Document must verify its caller and current actor/course access and ACL-prefilter results before responding.

The outbound bearer credential is Retrieval-to-Document-specific. No inbound Chat service authorization header, browser cookie, CSRF value, arbitrary header, final K, pipeline variant, or caller-controlled URL is forwarded. The delegation reference is a narrowly named, explicit transport value and is neither logged nor persisted by Retrieval.

## Success response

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

All provider DTOs and the contract reject unknown fields, including `evidenceId`: Retrieval generates evidence IDs. Adding a response field means changing the contract and these DTOs first.

An empty `candidates` array with the valid success envelope means a successful search with no matching authorized candidates. It is never used to represent a timeout, denial, malformed response, or provider outage.

## Failure behavior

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

The adapter ignores upstream messages and bodies when mapping errors. It maps HTTP 403 to `ACCESS_DENIED` only if the complete failure envelope is valid and its code is exactly `ACCESS_DENIED`; every other 403 (including ambiguous/provider-specific codes) maps to 502 `UPSTREAM_INVALID_RESPONSE`. Upstream 401 never becomes caller 401. HTTP 409 maps to 503 `INDEX_VERSION_MISMATCH` under the same rule: a valid envelope with exactly that code; any other 409 maps to 502. It is a 503 because an index change is temporary and Chat reports unknown 4xx statuses as a bad question. HTTP 429/503 and transport availability failures map to 503 `DEPENDENCY_UNAVAILABLE`; HTTP 408/504 and phase/overall timeouts map to 504 `UPSTREAM_TIMEOUT`. Other statuses, redirects, oversized bodies, and malformed JSON/envelopes map to 502 `UPSTREAM_INVALID_RESPONSE`.

The adapter performs no automatic retries and does not follow redirects.

## Operational assumptions

**Response encoding policy: PROVISIONAL — NOT OWNER APPROVED.** Retrieval sends `Accept-Encoding: identity` and accepts an absent `Content-Encoding` or one explicit `identity` value. It rejects compressed, unknown, repeated, combined, empty or ambiguous encodings before reading response bytes; it does not automatically decompress provider responses. The configured response byte cap counts raw streamed bytes; Content-Length is only an early hint, and actual raw bytes are bounded before JSON parsing. This does not bound bytes already materialized by the HTTP transport or JSON object overhead. Document owner 03 must confirm this policy.

Provisional defaults are connect 2 s, read 5 s, write 2 s, pool 1 s, overall 8 s, 20 maximum connections, 10 keepalive connections, and 2 MiB maximum raw response body. These are not benchmarked SLAs. HTTPX phase timeouts do not replace the overall deadline. The body limit is checked using Content-Length only as an early hint and then against streamed raw bytes; response streams close on early rejection. This limit protects Retrieval from Document responses and does not resolve the separate inbound request-body deployment gate RET-REV02-02.

## Questions for Document owner (member 03)

Path, fields, error codes, evidence ID ownership and ordering are settled. Still open before runtime integration:

1. How Document verifies `X-Actor-Delegation` and enforces current tenant/course/document ACLs.
2. Whether chunk and document IDs stay stable across reprocessing, and duplicate identity behavior.
3. Score range per embedding model; no common range or threshold is assumed here.
4. Timeout/SLA, cancellation, rate limits, and retry policy.
5. Response size, compression, and content-type limits.
6. Provider-side contract tests against `contracts/examples/document-vector-search.v1.json`.

## Verification status

- Adapter behavior: synthetic HTTPX MockTransport tests only.
- Component ASGI flow: synthetic Tenant and Document HTTP fixtures only; no production provider was called.
- Consumer-side contract tests: run the shared examples through both the Document OpenAPI schemas and the adapter DTOs.
- Provider verification: **NOT TESTED**; no Document implementation was called.
- Live Chat-to-Retrieval proof issuance/forwarding and Document current-ACL enforcement: **NOT VERIFIED**; the available Chat client source does not supply the required proof header/service bearer.
- Production readiness requires all fixed service credentials and configured dependencies. Even if configured, this contract is not evidence of owner-approved authorization enforcement.
- Production behavior remains fail-closed when required configuration or authority/provider capabilities are absent.
