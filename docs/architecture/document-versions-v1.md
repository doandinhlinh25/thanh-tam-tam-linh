# Course document versions

Backend only. Personal documents and frontend are unchanged. Contract:
[OpenAPI](../../contracts/openapi/document-versions.v1.yaml),
[JSON examples](../../contracts/examples/document-versions.v1.json).

## Identity and processing

The existing document ID remains stable. Replacement accepts a validated PDF,
expectedVersion and Idempotency-Key, retires the current source and increments
documentVersion. Only COMPLETED/FAILED current content can be replaced. Restore
checks the retained source size and SHA-256, copies it into a new object and
creates another monotonically increasing version. It never changes version 3
back to version 1 or reactivates an old generation. No automatic historical
backfill: a legacy current version 7 starts with only version 7 visible.

The acceptance transaction includes root CAS, immutable retired snapshot,
operation receipt, D03-authority canonical version job, registered extraction
ledger, pending publication intent and audit. No legacy attempt or provenance
is fabricated; `attemptId` stays null until allocation by D03. The root starts
UPLOADED. A feature-gated dispatcher scans at most 25 pending version operations,
reuses IngestionIntentPublisher and its durable Redis/AOF claims, then moves
both job and root to QUEUED in one transaction fenced by tenant, document and
content version. An uncertain publication remains subject to main's existing
reconciliation and is never unconditionally replayed. D03 reservation, commit
preparation, extraction commit and current-version guards remain unchanged. HTTP
202 means accepted for processing, not completed. Processing/error detail and
reprocess use the existing document operations APIs. Retry keeps the same
content version; replacement and restoration create new content versions.

An operation key is scoped to tenant/course/document/requesting actor. Accepted
replays return the original acceptedVersion plus currentVersion/isCurrent and
never restore the root to an older version. Payload conflicts return 409.
Concurrent same-key requests may see UPLOADING; poll the owner-only operation
endpoint. Polling requires current document:read. ABORTED requires a fresh key.
The original upload key belongs to the original upload contract; after content
replacement its old checksum can conflict. It is not a version replacement key.

## Authorization

Live browser tokenAdmin and X-Tenant-Id go to Tenant reporting authorization,
which reuses CourseService.canAccessCourse(). History/detail need document:read,
replace/restore document:upload, purge document:delete. No new role/membership
rules. Mutations require allowlisted Origin and valid session CSRF. Interceptor
auth runs before lazy multipart resolution (existing resolve-lazily=true), then
the current actor/action/course fingerprint is checked again after object I/O,
before acceptance. Public version APIs reject actor delegation and actor/owner
spoof fields. Source keys and extracted content never appear in browser DTOs.

Document's service credential authenticates its call to Tenant, not the browser.
Tenant's internal errors remain code/reasonCode. Document preserves its existing
successful/data/error envelope; public failures use error.errorCode. Dependency
failure is 503, not a browser logout. Internal cleanup success uses code/data.

## Failure recovery and purge

Before uploading, persist a 120s reservation and orphan-cleanup intent. Candidate
source keys are unique to operation. If acceptance fails, keep the old root and
let durable cleanup compensate; never delete a speculative source after an
uncertain commit. An abandoned UPLOADING reservation becomes ABORTED during
cleanup after its lease expires. Cleanup must run to retire abandoned receipts.
Orphans are rechecked hourly after deletion to catch a late object PUT; do not
TTL these recovery records. Accepted operation sources are always protected.

Retired sources remain indefinitely until explicit purge. POST retired/purge is
an idempotent transition RETAINED -> PURGING, protected against restore and root
version changes by Mongo transactions. Current/newer content cannot be purged.
Cleanup removes only a server-generated operation prefix or the exact legacy
version source plus its `.processing/` prefix, bounded at 1000 objects per batch.
Failed/partial deletion remains pending and is retried; it never reports success.

After the object store is confirmed empty, a dedicated external vector owner
claims VECTOR_PENDING work through the private cleanup API. It must delete only
the exact tenant/course/documentVersion, across all attempts/generations, verify
there are no surviving writers, then acknowledge with its dedicated credential
and live 120s lease. Expired leases must be re-claimed and deletion repeated
idempotently. A matching completed lease can replay completion. Only then does
Document transactionally deletes exact-version jobs/attempts/outbox, D03
registration/publication records and extracted pages, then produces a
PURGED history tombstone. Audits and minimal operation receipts remain. Other
versions, the current source and neighbouring documents remain intact.

There is no vector-store owner implementation in this baseline. The claim/ack
contract is implemented; actual vector deletion and full ingestion E2E are not.
Do not set readiness flags without independent worker/search integration proof.

## Rollout and rollback

1. Back up Document Mongo metadata and private bucket. Use a replica set. No real
   data migration or deployment was performed by this feature.
2. Set OPERATIONS_MIGRATION_URI outside Git to the Document-owned database. Run
   `node scripts/operations-migrate.mjs document --dry-run`, inspect additive
   indexes, then explicitly approved `--apply`. Dry-run exits nonzero if missing.
   It never rewrites source data. Startup checks exact index order, uniqueness and
   rejects partial/sparse/hidden/TTL/non-simple-collation variants.
3. Keep DOCUMENT_VERSIONING_ENABLED, DOCUMENT_VERSION_SEARCH_FENCE_READY,
   DOCUMENT_VERSION_CLEANUP_ENABLED and DOCUMENT_VERSION_VECTOR_CLEANUP_READY
   false until required handoffs are verified. Writes also require existing
   DOCUMENT_OPERATIONS_ENABLED and DOCUMENT_WORKER_V2_READY.
4. Supply a distinct DOCUMENT_VERSION_CLEANUP_TOKEN (minimum 32 chars) outside
   Git. Startup rejects reuse of Document authorization/ingestion/private-worker
   credentials when vector cleanup readiness is enabled. No cleanup internal
   route is published by Kong. Protect it with private networking.
5. Verify search rejects obsolete documentVersion/activeGeneration and respects
   current course authorization on every access. Verify external workers stop
   publishing stale generations after lease/version loss; verify exact vector
   deletion before enabling purge completion. Inspect cleanup backlog and failed
   records. Without the external owner, purge stays PURGING.
6. Run real PDF/S3/queue/vector E2E, obtain independent review and rollout
   approval. Any storage quota feature integrated later must count retained
   sources and restore copies, and release quota only after confirmed cleanup.
   This baseline does not contain that separate quota PR; this is an integration
   gate before enabling version writes with quota enforcement.

Disable versioning to close public version operations; retain cleanup enabled
only when approved recovery should continue. Disabling flags cannot undo an
accepted replacement or a purge. Restore retained content through a new version;
purged content requires backup recovery. Do not drop index/history/outbox state
while pending operations or cleanup exist. Gateway permits up to 180s and never
retries mutations automatically; storage calls have explicit deadlines. No
frontend integration is included.
