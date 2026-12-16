# Owner-private document library

Branch: `feat/duy-tam-personal-document-library-20261206`, base `11cf7ea` (PR #30).
The user chose private to the owner only. Frontend remains unchanged; its demo
file/progress state has not been connected to these APIs.

## Mapping to the existing screen

`apps/web/src/features/student/pages/StudentDocumentsPage.tsx` accepts PDF/DOCX,
selects an enrolled course and displays name/format/size/date with removal.
Backend supplies actual metadata and bytes, current processing/deletion state
and pagination. Name/format/uploadedAt have direct counterparts; byteSize is
numeric for a future client to format. Actual raw status/uiStatus replaces the
demo-only `added` state when frontend integration is separately authorized.

A course is an optional private organizational label. Tenant verifies current
course:read when it is attached at upload. Later losing that course enrollment
does not turn an owned file into a shared course file or change its ownership;
selected-tenant membership is still required. There is no share/move-to-course
operation and no personal document feed in course dashboard/review APIs.

## Public APIs

| Route | Behavior |
| --- | --- |
| GET /api/v1/personal-documents | Own selected-tenant list; q/courseId/status/page/pageSize |
| POST /api/v1/personal-documents | One multipart file, optional courseId label, Idempotency-Key; HTTP 202 stored/accepted |
| GET /api/v1/personal-documents/{id} | Own metadata, counts/state/error |
| GET /api/v1/personal-documents/{id}/content | Own original bytes; PDF inline, DOCX authenticated attachment |
| GET /api/v1/personal-documents/{id}/processing | Actual stage/lease/dispatch state; percent remains null |
| DELETE /api/v1/personal-documents/{id} | Empty body; revoke reads now, durable cleanup; 202 pending, 200 on completed replay |
| GET /api/v1/personal-documents/{id}/deletion | Own tombstone and cleanup status, not document content |

Requires tokenAdmin cookie and X-Tenant-Id. Mutations require allowed Origin and
session-bound X-CSRF-Token. A header interceptor verifies identity before lazy
multipart resolution. Browser owner IDs, unknown form fields, duplicate selectors
and multiple files are rejected. Read identity is rechecked before response.
All DB operations use verified tenant + owner; admin has no application bypass.
Other owner/tenant/deleted content returns 404. Responses are no-store.

PDF/DOCX original content never uses a public/presigned URL. Source bytes are
size-limited and checksum-checked; response uses nosniff and CSP sandbox. PDF is
inline; DOCX is an attachment because no Word-to-HTML/PDF renderer is implemented.
Private storage keys, checksums, owner ID, upload claims and lease tokens/hashes
are excluded from browser metadata.

## Identity and storage boundaries

Document calls dedicated Tenant `POST /internal/authorization/personal-documents`
with existing DOCUMENT_SERVICE_TOKEN and forwarded browser cookie. Tenant reuses
Auth introspection, AuthorizationService.getContext and optional
CourseService.canAccessCourse(course:read). It returns canonical userId/tenantId
and csrfVerified. The old Chat context endpoint still rejects Document credentials;
the new endpoint rejects Chat credentials. No membership/course ACL is recreated.

Private collections are `personal_documents`, `personal_ingestion_outbox` and
`personal_document_cleanup`, in Document's own database. They are not queried by
course document/dashboard or Chat feedback code. Server-generated object prefix:
`personal/v1/{tenantId}/{ownerUserId}/{documentId}/`. No cross-service DB reads.

## Upload validation and durability

Effective source size limit is min(MAX_UPLOAD_BYTES, 20 MiB), additionally subject
to the existing multipart server limit. PDF requires matching extension/MIME and
signature; full PDF parsing is the worker's responsibility. DOCX requires matching
MIME/extension, bounded ZIP entries/expanded bytes and expected XML parts/roots;
DTD/entities, path traversal, duplicate entries, macro package entries and
oversized expansion are rejected. Nothing is extracted to filesystem. These are
format checks, not a malware scanner or complete OOXML conformance engine.

Upload reserves a durable owner/tenant/key record before S3 PUT. Same key binds
checksum and optional course label. Active concurrent upload returns
UPLOAD_IN_PROGRESS; same completed content/key replays the same record. Different
content/label returns 409. Failed/interrupted storage can reacquire a short upload
lease and retry with the same key. Private S3 PUT has a bounded call timeout.

After storage, a Mongo transaction promotes UPLOADED and inserts the private
outbox. Unknown commit results never trigger deletion of possibly committed
source bytes. The durable reservation supports retry/recovery. A deleted key is
retired; it never resurrects a file. This is not a Mongo+S3 distributed transaction.

## Processing and private worker handoff

UPLOADING/UPLOADED/QUEUED map to pending; PROCESSING to processing; FAILED_UPLOAD/
FAILED to failed; COMPLETED to completed. Percent stays null. Without a compatible
worker the file stays stored, processingAvailable=false and WORKER_NOT_READY;
the API never reports QUEUED/COMPLETED merely because a timer elapsed.

Outbox publishes only to `personal-document-ingestion`, event
`personal-document.ingest.requested` v1, with explicit PERSONAL/tenant/owner/work
identity and format. No browser JWT/cookie or storage URL is queued. Redis Lua
dedup fences repeated delivery; ack updates QUEUED only when appropriate. Bounded
backoff retains work; after 20 dispatch/cleanup failures a row is BLOCKED for an
operator to recover without creating another work identity.

Internal-only `/internal/personal-documents/{id}/claim` and `/events` require
a dedicated private worker credential, exact owner/tenant/attempt and current
60-second lease. Stages processing/extracting/chunking/embedding/indexing are
worker-reported and cannot regress. Lease expiry becomes FAILED; stale/deleted
callbacks cannot publish completion. Completion requires current generation,
artifact commit attestation and actual expected manifest existence. PDF requires
real page count; DOCX can keep pageCount=null rather than invent pagination.
chunkCount must be known/nonnegative. Terminal replay is idempotent.

The actual PDF/DOCX parser, embedding/vector writer and personal RAG integration
are not present. Existing personal chat stays fail-closed. Do not enable private
worker readiness until a consumer proves owner isolation, lease/deletion fencing,
safe artifact generation and cleanup. In particular, do not point this stream at
the course consumer. External vector storage needs its own owner/deletion adapter
before integration; this library does not claim that adapter exists.

## Deletion and recovery

DELETE atomically tombstones the document, cancels pending dispatch, invalidates
upload/worker promotion and records cleanup. Content/detail/list stop exposing it
immediately. Physical cleanup waits for an existing upload/worker lease window,
then deletes only the server-generated private prefix in bounded S3 batches and
rechecks emptiness. Errors retain a PENDING/BLOCKED task; API reports cleanupPending
and cleanup status, never a false physical success. Late upload completion after
deletion reopens cleanup, including when an earlier pass already finished.

DELETED denotes the current object prefix cleanup acknowledgement. Bucket object
versions/backups/retention and external vector stores remain storage-operator/
consumer responsibilities; no universal backup erasure is claimed. Minimal
owner/id/key tombstone remains to prevent idempotent resurrection. Cleanup clears
file name/checksum/source key/counts from the document. A disabled feature still
needs existing cleanup work drained/recovered before permanent shutdown.

## Configuration, migration and rollout

Examples add names only; real .env stays outside Git:

- PERSONAL_DOCUMENTS_ENABLED defaults false.
- PERSONAL_DOCUMENT_CONTEXT_URL points to Tenant's new internal endpoint.
- PERSONAL_DOCUMENT_WORKER_READY defaults false.
- PERSONAL_DOCUMENT_WORKER_TOKEN is a new dedicated >=32-character value outside
  Git. When worker-ready is enabled, startup rejects reuse of Document→Tenant or
  course worker credentials. Existing DOCUMENT_ALLOWED_ORIGINS applies to writes.

Set OPERATIONS_MIGRATION_URI to Document's own replica-set database, then run
`node scripts/operations-migrate.mjs document --dry-run`, `--apply`, and a final
`--dry-run`. New private indexes are additive; enabled startup checks the unique
owner upload index. No real migration was run during implementation. Auth and
other services' databases must not be passed to this migration.

Exact gateway routes expose only the listed public methods. Internal context,
worker, personal chat and sharing endpoints are not exposed by the private file
service. Existing course gateway/OPA/Actor contracts remain unchanged.

Rollout storage/read/delete after migration, config, role/privacy review and real
S3 checks. Keep private-worker gate closed until handoff evidence. Rollback stops
new work, drains existing cleanup/outbox and closes gates/routes without dropping
user data, volumes or idempotency records. No production deployment is included.

## Verification boundary

Native tests use a disposable Mongo replica set, real Auth/Tenant HTTP context,
Java HTTP authorization transport, explicit in-memory object storage and mocked
Redis/S3 boundaries. They cover owner/tenant isolation, same-key races, failed
upload recovery, current enrollment tag validation, deletion while processing,
late uploads, real status/manifest fencing, safe DOCX and private queue separation.
Node regression/typecheck and static gateway checks are additional evidence.
Real Docker/Kong/S3/Redis/private-worker/browser E2E, remote CI and independent
review remain unverified. No frontend, production secret or deployment changed.
