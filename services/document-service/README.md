# Document Service

Actor Delegation support: `IDelegatedCourseAuthorizationGateway` checks Tenant's current `chat:ask`
authorization using a Document service credential and `X-Actor-Delegation`, never a browser Cookie.
Enable its bean only with `ACTOR_DELEGATION_ENABLED=true`, configure `DOCUMENT_ACTOR_AUTH_URL` to
Tenant's `/internal/authorization/actor-delegation`, and reuse the private DOCUMENT_SERVICE_TOKEN.
Call before search and again before releasing candidates; still enforce actual document ACL/READY/version/deletion.
Main currently has no vector-search controller/store; this adapter does not add or claim to protect one.
See [contract/runbook](../../docs/architecture/actor-delegation-v1.md) and
[JSON examples](../../contracts/examples/actor-delegation.v1.json).

Spring Boot 3.5 / Java 21 implementation of `POST /api/v1/courses/{courseId}/documents` in `contracts/openapi/document.v1.yaml`.

Java packages under `com.linh.document`:

- `controller`: upload endpoint; `services.authorization`: course permission check before controller reads the file.
- `dto.request`, `dto.response`: request validation and public response models.
- `services.business`, `services.authorization`, `services.queue`, and `services.storage`: interfaces and their implementations; `utils`: job ID helper.
- `entity`, `constants`, `exception`: MongoDB document mapping, shared values, and error handling.
- `repository`: Spring Data MongoDB queries, with unique compound indexes and Mongo transactions for ingestion jobs/status.

`DocumentApplication` remains in the root package so Spring Boot can discover all components.

## Start

1. Use a MongoDB replica set and a dedicated readWrite user for document_sandbox (or tt_document_db). Set DOCUMENT_MONGODB_URI with its own authSource. Indexes are initialized on startup; no SQL connection is opened.
2. Create a private S3 compatible bucket and provide Redis with Streams enabled.
3. Start Auth Service and Tenant Service. Set the environment variables in `.env.example` for Document Service. Its default `DOCUMENT_UPLOAD_AUTH_URL` is `http://localhost:4002/internal/authorization/course`.
4. Set `DOCUMENT_SERVICE_TOKEN` to the same private value in both Document Service and Tenant Service environments. Generate a value of at least 32 characters; do not commit the value. Tenant Service also needs its own `AUTH_TENANT_TOKEN` matching Auth Service.
5. Run `./mvnw spring-boot:run` (Windows: `.\mvnw.cmd spring-boot:run`).

The Maven Wrapper downloads its pinned Maven distribution automatically. Java 21 is required. Run tests with `./mvnw test` or `.\mvnw.cmd test`.

## Upload

```bash
curl -X POST 'http://localhost:8080/api/v1/courses/507f1f77bcf86cd799439011/documents' \
  -H 'Cookie: tokenAdmin=USER_JWT' \
  -H 'Idempotency-Key: pdf-upload-1' \
  -F 'file=@example.pdf;type=application/pdf'
```

Replace the example course ID with the 24-character MongoDB ObjectId of an existing course and `USER_JWT` with the `tokenAdmin` cookie returned by Auth Service login. The user must have upload permission for that course. The Spring MVC authorization interceptor sends the original session cookie and course ID to Tenant Service before the controller reads the multipart body. Tenant Service authenticates the Document Service token, validates the session through Auth Service, and checks course access. A successful response is `{"successful":true,"data":{"allowed":true,"tenantId":"...","userId":"..."}}`; missing or invalid credentials return HTTP 401 and insufficient course access returns HTTP 403. Tenant/user IDs supplied by the client are ignored. Set DOCUMENT_UPLOAD_AUTH_URL to the Tenant internal endpoint and give Tenant/Document the same DOCUMENT_SERVICE_TOKEN. Kong authentication and routing still need configuration.

To verify the integration, upload a PDF with an authorized lecturer or tenant owner session and expect HTTP 202. Repeat without the cookie and expect HTTP 401; repeat with a valid session that lacks access to the course and expect HTTP 403. Only the authorized request should create document metadata, store the PDF, and publish an ingestion event. These checks require running Auth, Tenant, Document, MongoDB, Redis, and S3-compatible storage.

The PDF is stored privately under `tenantId/courseId/documentId/1.pdf`. Metadata is stored in MongoDB. An event matching `contracts/events/document-ingest-requested.v1.schema.json` is added to the Redis Stream `document-ingestion` in its `payload` field. Consumers must check the document and tenant again and handle `jobId` idempotently. If publication fails, the upload stays `UPLOADED`; retrying with the same key and bytes publishes it again. Configure Redis persistence for durable processing.

Upload validation checks the declared `application/pdf` MIME type and the leading `%PDF-` magic bytes only. It does not verify the full PDF structure or whether the file contains a text layer. HTTP 202 with `QUEUED` means upload and queueing were accepted; it does not mean the document is `READY` or searchable.

The D03 worker commits extracted pages and audit evidence in MongoDB. With
`DOCUMENT_CHUNKING_ENABLED=true`, the internal `CommittedChunkReader.read(source, operationId)`
rebuilds D04 chunks from a single verified course extraction snapshot. Tokenization
runs after the read transaction. This bean does not schedule embedding, write vectors,
or change PROCESSING to READY. An indexing worker must recheck the current operation,
version and lifecycle at activation. Course delete and vector search remain pending.

For the PDF-to-chunks integration test set `DOCUMENT_PAGES_TEST_MONGODB_URI` to a
disposable replica set on 127.0.0.1 with database `d03_pages_fixture`, then run
`./mvnw -Dtest=CommittedChunkReaderIntegrationTest test`. It uses a stub object read.

## Isolated integration environment

From the repository root, run npm run sandbox:init, npm run sandbox:up, then npm run sandbox:smoke. See [sandbox setup](../../infrastructure/sandbox/README.md). GET /health/live reports liveness; GET /health/ready checks MongoDB collections, Redis and S3 bucket access.

## R1 conversion and rollback

Only existing upload persistence changed. See [mapping, cutover and rollback](database/R1-MIGRATION-ROLLBACK.md). The preserved SQL migration is historical rollback material and is not executed by the Mongo runtime. Docker integration and operational cutover require separate verification; unit tests do not prove a complete upload stack.

## Document operations v1

Added scoped list/detail/processing and durable manual reprocess acceptance.
DOCUMENT_OPERATIONS_ENABLED, DOCUMENT_REPROCESS_ENABLED and
DOCUMENT_WORKER_V2_READY all default false. Apply the additive operations indexes
before enabling retry. Configure the Tenant reporting authorization URL, service,
reporting and worker credentials, and allowed origins outside Git.

Retry preserves content version and creates a new fenced attempt/outbox/audit;
HTTP 202 does not mean processing completed. Private worker claim/events require
leases and committed generation artifacts. A real PDF/vector consumer is still
an external dependency; keep retry closed until its E2E evidence is available.
See [operations/migration/recovery guide](../../docs/architecture/backend-operations-v1.md)
and [OpenAPI](../../contracts/openapi/document-operations.v1.yaml).

Tenant-wide search is available at `GET /api/v1/tenants/{tenantId}/documents`
with optional courseId/q/status/page/pageSize, matching X-Tenant-Id and current
read permissions. Lists now include totalPages/hasNextPage/hasPreviousPage.
See [search/filter/pagination semantics](../../docs/architecture/search-filter-pagination-v1.md).

Processing now includes current job/attempt timing, lease health, specific safe
failure reasons, dispatch delay information and retry configuration/state hints.
Completed/failed responses use pollAfterSeconds=0; active work uses 5. Worker
HEARTBEAT may report a genuine monotonic stage. Retry clears old counts/excerpt
until new completion; frontend and real worker integration are separate.
See [document tracking/reprocess guide](../../docs/architecture/document-tracking-reprocess-v1.md).

## Owner-private personal library

`/api/v1/personal-documents` adds owner/tenant-scoped PDF/DOCX upload, list/detail,
authenticated original content, processing, delete and cleanup status. PDF is
inline; DOCX is an attachment. Optional courseId is a private label, not sharing.
No admin bypass or personal RAG integration. Apply additive private indexes before
PERSONAL_DOCUMENTS_ENABLED; PERSONAL_DOCUMENT_WORKER_READY stays false until a
compatible private worker/cleanup contract is verified. Real .env secrets stay
outside Git. See [private library contract/config/recovery](../../docs/architecture/personal-document-library-v1.md)
and [OpenAPI](../../contracts/openapi/personal-documents.v1.yaml).

## Course document versions

Backend version history, PDF replacement, restore into a new revision and explicit
retired-version purge use current Tenant read/upload/delete rights. All version
rollout flags default false. Purge completion requires the external vector owner;
the private claim/ack contract does not implement a vector store. Apply additive
indexes and verify worker/search fences before enabling. See
[version contract, recovery and rollout](../../docs/architecture/document-versions-v1.md).

## Qwen and Retrieval readiness

Use the pinned model, revision and index from `.env.example` with
`DOCUMENT_CHUNKING_ENABLED=true`, `DOCUMENT_EMBEDDING_ENABLED=true`, `DOCUMENT_EMBEDDING_DIMENSION=1024`,
`DOCUMENT_EMBEDDING_REQUEST_DIMENSIONS=false` and `DOCUMENT_EMBEDDING_LOCAL_PORT=8090`.
The model must listen on loopback in Document's network namespace.
Enable `ACTOR_DELEGATION_ENABLED`, configure `DOCUMENT_ACTOR_AUTH_URL` and share
a dedicated `RETRIEVAL_TO_DOCUMENT_TOKEN` (at least 32 characters) with Retrieval.
Keep the endpoint internal. The status check sends a short inference request for
each probe when a matching active COURSE generation exists. A green response
does not attest to the completeness of every document. Check each upload separately.
Before course deletion, configure `DOCUMENT_UPLOAD_AUTH_URL` for Tenant's
`/internal/authorization/course` and `DOCUMENT_REPORTING_AUTH_URL` for
`/internal/reporting/authorize`. Apply the Document migration, verify bucket
versioning and quota, then enable `DOCUMENT_COURSE_DELETION_ENABLED` on the
isolated sandbox. Keep notification production disabled pending owner approval.
See [L09 results](../../docs/reports/2026-12-22/linh-l09.md) and
[index, deletion and rollback procedures](../../docs/runbooks/linh-index.md).


### Exact-source final authority for Chat

`POST /internal/v1/documents/verify-sources` is an internal endpoint active with
`document.embedding.enabled` and `document.delegation.enabled`. Configure a dedicated
`CHAT_TO_DOCUMENT_SERVICE_TOKEN` shared only with Chat, separate from
`RETRIEVAL_TO_DOCUMENT_TOKEN` and Document->Tenant credentials. It accepts no browser
identity as authority: opaque `X-Actor-Delegation` is checked via the existing
`IDelegatedCourseAuthorizationGateway` and live Tenant course policy. Cookies are
not forwarded by Chat to this endpoint.

The bounded request contains1–8 exact source tuples, no question or raw text.
Document verifies all sources against current COURSE/COMPLETED/READY documents,
version, active generation/profile, chunk, page range and UTF8 text SHA256.
It repeats the database snapshot after a second live authorization check. Missing,
replaced/deleted/private or changed sources deny the entire request. Service
credential failure401 differs from actor/source denial403; dependency failure503
never grants access. Responses are no-store, contain exact correlated identities
only, and do not reveal per-source denial/existence or text.

This is a current decision at verification time, not a cross-service transaction
with Chat's response delivery. No re-embedding, ranking, migration or new indexes.
Deploy this endpoint and both matching credentials before enabling Chat's existing
`CHAT_REQUIRE_FINAL_AUTHORITY` flag. See the new source-verification OpenAPI/JSON
contract for request, response and sanitized errors.
