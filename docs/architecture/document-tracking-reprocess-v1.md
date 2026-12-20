# Document tracking and manual reprocessing

Backend follow-up on branch `feat/duy-tam-document-tracking-reprocess-20261206`,
based on `6a05c57` (PR #28, which includes PR #27's operations prerequisites).
No frontend change or connection of the demo UI is included.

## Public API

- `GET /api/v1/courses/{courseId}/documents/{documentId}`: scoped metadata, known
  page/chunk counts, raw/UI status, bounded committed excerpt and sanitized error.
- `GET /api/v1/courses/{courseId}/documents/{documentId}/processing`: current
  document/job/attempt, stage, timestamps, lease health, dispatch state and retry
  configuration/state information.
- `POST /api/v1/courses/{courseId}/documents/{documentId}/reprocess`: durable
  manual retry acceptance; HTTP 202 with the attempt after transaction commit.

All routes reuse the existing session and Tenant course authorization, selected
`X-Tenant-Id`, exact gateway paths and no-store response policy. POST requires
current `document:upload`, allowed Origin, session-bound X-CSRF-Token, an empty
body and Idempotency-Key. Reading metadata never grants mutation permission.

OpenAPI: `contracts/openapi/document-operations.v1.yaml`.
Request/example excerpts: `contracts/examples/dashboard-feedback-document-operations.v1.json`.

## Status and real metadata

| Raw state | UI state | Tracking behavior |
| --- | --- | --- |
| UPLOADED/QUEUED/RETRY_PENDING | pending | Job visible even before first worker claim; dispatch information only if a retry outbox exists |
| PROCESSING | processing | Worker heartbeat/stage and lease expiry visible; no simulated percentage |
| COMPLETED | completed | Known page/chunk counts and optional bounded excerpt from the committed current generation |
| FAILED | failed | Safe reason/message and retryable classification; finished timestamp recorded |

`progress` remains null because there is no reliable percentage calculation.
`pollAfterSeconds` is 5 while pending/processing, 0 for terminal completed/failed.
An initial queued job may have no attempt until the first actual worker claim;
this is reported as null, not a fabricated worker run.

Each attempt now reports queuedAt/startedAt/heartbeatAt/finishedAt, leaseExpiresAt,
leaseExpired, completion counts and safe failure. leaseExpired=true is a read
observation; the sweeper subsequently persists FAILED/WORKER_LEASE_EXPIRED.
The read does not mutate job state or prolong a worker lease. Never return lease
token/hash, object-store source key, outbox claim owner, credentials or raw stack.
Attempt/outbox lookups match tenant, document, content version and current attempt.

Manual retry clears old pageCount/chunkCount/excerpt/finishedAt from document
metadata. They stay unknown until the new attempt commits a result. Content
version and original source are preserved. Completion writes counts to both the
document and its attempt; failure/lease expiry writes the reason to both records.
Legacy records without added metadata remain null rather than backfilled facts.

## Failure and retry semantics

| Safe reason | Retryable classification | Meaning |
| --- | --- | --- |
| INGESTION_FAILED | yes for the recognized stored code | Processing failed; validate source or retry |
| WORKER_LEASE_EXPIRED | yes | Worker stopped renewing its current lease |
| SOURCE_MISSING | no | Original file unavailable; upload a valid source again |
| UNSUPPORTED_FORMAT | no | File format unsupported |

Unknown raw failures are sanitized to a generic public reason; they are not
automatically made retryable by a read. Raw failure text is never sent to clients.
The source preflight on POST returns DOCUMENT_SOURCE_MISSING if S3 HEAD says the
original is absent, without creating an attempt/outbox/audit or changing status.
Transient storage errors retain dependency semantics.

Indexing failures of an already extracted document are retryable. They are stored
as `INDEXING_FAILED` and reported publicly as `INGESTION_FAILED`. A manual retry
keeps the extracted pages, drops the unpublished vectors of that generation and
returns a PROCESSING attempt at stage `indexing`. No Redis message is sent.

Processing response `reprocess` contains:

- `enabled`: both retry and compatible-worker gates are enabled.
- `stateEligible`: current state is FAILED with a known retryable reason.
- `reasonCode`: FEATURE_DISABLED, REPROCESS_NOT_ALLOWED or null.

This is **configuration/state only**. It does not prove the caller has upload
permission, the object still exists, or the hourly limit remains available. POST
always rechecks those conditions. It creates one attempt/outbox/audit in a Mongo
transaction, preserves content version and fences concurrent changes. Same
actor/document/key replays that attempt even after its state changes or the
document reaches the retry rate limit. Other keys are limited to three accepted
manual retries/document/hour; a fourth returns 429 with Retry-After.

HTTP 202 means accepted durably, not queued or completed. A dispatcher failure
keeps the durable work: public dispatch view shows PENDING and nextRetryAt or
BLOCKED with a safe message for operator attention. SENT suppresses stale delay
errors. No new browser force-retry/resume operation is provided.

## Private worker contract

Existing internal claim/events endpoints still require the dedicated worker
credential and a valid current lease; gateway exposes neither endpoint.
HEARTBEAT optionally reports a genuine stage from:
`processing → extracting → chunking → embedding → indexing`.
Stages may be omitted or skipped for compatibility, but cannot regress within
one attempt. Unknown stages and a stage on terminal callbacks are rejected.
These labels record the worker's report, not timer-driven progress.

FAILED/COMPLETED callback signatures remain compatible when stage is omitted.
Terminal replay digest is unchanged. Completion still requires a current lease,
current content version/attempt, matching generation, positive pages/nonnegative
chunks and an actual S3 manifest at the expected generation key. Metadata fencing
does not implement the external worker/vector writer or validate every artifact
inside that manifest; their handoff and real E2E remain necessary.

## Rollout and verification boundary

Existing DOCUMENT_OPERATIONS_ENABLED, DOCUMENT_REPROCESS_ENABLED and
DOCUMENT_WORKER_V2_READY gates remain false by default. No new secret, dependency,
index migration or real environment change is required for this follow-up.
Keep the worker/retry gate closed until a compatible PDF/parser/vector consumer
passes real integration checks. See `backend-operations-v1.md` for credential,
migration, outbox recovery and rollback details.

Local checks exercise native Mongo transactions plus real Auth/Tenant HTTP
permission/Origin/CSRF checks. Java object storage uses an explicit fixture;
this is not real PDF/Redis/S3/vector/Kong/browser E2E. CI configuration includes
this branch prefix, but remote CI is not triggered without an authorized push.
