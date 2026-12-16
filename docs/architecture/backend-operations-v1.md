# Backend operations v1

Implementation branch: `feat/duy-tam-dashboard-feedback-document-20261206`.
Base: `176cd0e7909d5379106f6a6b2efb768d6c55794b` (gateway PR #26;
still unmerged when this branch was created). No production rollout is implied.
Frontend is unchanged and still needs a separately approved API integration.

## APIs and ownership

Tenant owns `GET /api/v1/tenants/{tenantId}/dashboard` and current reporting
authorization. Chat owns feedback list/detail/summary under that tenant. Document
owns course document list/detail/processing and POST reprocess. See OpenAPI
`dashboard.v1.yaml`, `chat.yaml`, `document-operations.v1.yaml`,
`reporting-authorization.v1.yaml` and `management-actor.v1.yaml` in
`contracts/openapi/`, and `contracts/examples/dashboard-feedback-document-operations.v1.json`.

Each service reads its own database. Tenant resolves active membership and reuses
`CourseService.canAccessCourse()` for every candidate course. Management reports
require tenant_owner/tenant_admin or an assigned lecturer; platform role alone
does not bypass tenant membership. Scope is capped at 5000 candidate courses;
exceeding the cap fails explicitly rather than returning a truncated total.

Public reads require the existing tokenAdmin session. Course document routes also
require `X-Tenant-Id`; feedback rejects a selected-tenant header that disagrees
with the URL. Reprocess requires upload permission, allowed Origin, session-bound
`X-CSRF-Token`, and `Idempotency-Key`. A management reference cannot authorize it.
Public responses use each service's existing envelope and `Cache-Control: no-store`.

Dashboard calls Document and Chat internal summaries in parallel. Summaries must
match the current scope fingerprint; final identity/scope is checked again before
return. Unavailable sections are explicitly null with `partial=true`, never zero
stand-ins. Evaluation is unavailable; teacher member totals are null. There is
no dashboard cache. HTTP budgets are 3 seconds/downstream within a 5 second
aggregation budget; database operations can still depend on driver availability.

## Service credentials and management actor

Credentials belong in deployment configuration outside Git; examples contain
names only. Generate independent random values of at least 32 characters.

| Variable | Holders / purpose |
| --- | --- |
| AUTH_TENANT_TOKEN | Auth + Tenant; issue/introspect/revoke management reference and existing identity calls |
| DOCUMENT_SERVICE_TOKEN | Document + Tenant; current document read/upload authorization |
| CHAT_SERVICE_TOKEN | Chat + Tenant; current feedback review authorization |
| DOCUMENT_REPORTING_TOKEN | Tenant + Document + Auth; authenticate Document summary caller / allowed proof consumer |
| CHAT_REPORTING_TOKEN | Tenant + Chat + Auth; authenticate Chat summary caller / allowed proof consumer |
| DOCUMENT_WORKER_TOKEN | Document + trusted ingestion worker only; private claim/events |

Auth startup rejects enabled management configuration if issuer/reporting keys
are missing, too short or equal. Chat/Document service authorization keys must
also be distinct so Tenant can determine exactly one caller.

Management references use the familiar `ad1_` opaque syntax in a **separate**
`management_actors` collection, purpose `reporting:read`, tenant binding, hashed
reference and issuer-key binding. Lifetime is at most 60 seconds/session expiry;
live Auth session/account checks and Tenant membership/course checks run on use.
They cannot be introspected as old chat:ask delegation. No browser-provided
actor ID, role, course list or reporting key is trusted. References are revoked
after aggregation; TTL is the cleanup fallback. Do not log reference/cookie/key.

`SERVICE_CREDENTIAL_INVALID` identifies a direct internal authentication failure;
`SESSION_INVALID` identifies an invalid live user session. Consumer adapters map
bad upstream credentials/malformed responses to dependency errors, not logout.
`ACCESS_DENIED`, `RESOURCE_NOT_FOUND`, `VALIDATION_FAILED`,
`PROCESSING_CONFLICT`, `REPROCESS_NOT_ALLOWED`, `RETRY_RATE_LIMITED` and
dependency codes are described by the contracts. Document currently collapses
transport/timeouts to 503 `DEPENDENCY_UNAVAILABLE`; Tenant HTTP timeout is 504.
Read clients can retry transient dependencies with a bounded delay. Reprocess
must reuse its original idempotency key after an uncertain response.

Kong exposes exact approved public paths only, with retries=0 for the new
services. Internal reporting, Auth proof and worker routes have no public route.
Existing business OPA routes remain in force. Gateway TLS/Origin allowlisting
and backend CSRF/ACL checks are complementary; edge routing is not user identity.

## Feedback privacy

Existing submission accepts optional `shareForReview`. Omitted preserves a prior
choice, true opts in, false withdraws and removes the review snapshot. Opt-in
requires current `feedback:write` course authorization, owner scope,
course_only conversation and official course citations. Personal/mixed chats
and legacy records without explicit consent are excluded from review.

Snapshot question/answer is bounded (8000/16000 characters) and created from
server-owned messages inside the existing transaction. It contains the related
Q/A only, not conversation history, credentials or storage keys. Author label is
a pseudonym, not an unverified browser name or a cross-database user lookup.
Read queries exclude deleted parent conversations; existing owner deletion
cleanup removes feedback. Filters/counts use the same tenant/course/consent set.
Search is escaped literal text, dates are UTC with inclusive from/exclusive to,
and pages are bounded. This is read-only management; there is no new moderator
assignment/resolution workflow. Existing frontend does not yet send this opt-in,
so private records will not appear simply because the backend is enabled.

## Document processing and worker handoff

Read DTOs map UPLOADED/QUEUED/RETRY_PENDING to pending, PROCESSING to processing,
COMPLETED to completed, FAILED to failed. Progress and unknown counts are null;
no timer simulates completion. Source storage key/lease hashes never appear in
public DTOs. A bounded excerpt is optional and returned only from a completed,
current generation; the trusted worker may submit up to 4000 characters.

Manual retry accepts only retryable FAILED documents, checks the original S3
object exists, and keeps content version unchanged. A Mongo transaction creates
one attempt, durable outbox and audit, with CAS against current state. Unique
actor/document/key fencing replays the original acceptance. The limit is three
manual attempts/document/hour. HTTP 202 means durable acceptance, not completion.

Dispatcher claims bounded outbox batches, uses Redis Lua for attempt-aware
dedup+XADD, and acknowledges in Mongo. Publish-before-ack replay uses the same
attempt key. Retry delay is bounded; after DOCUMENT_MAX_DISPATCH_FAILURES
(default 20), outbox stays BLOCKED for operator recovery. Do not delete accepted
attempt/outbox/dedup records to make a retry look successful. Recover only after
checking worker/current attempt and fixing the dependency; controlled repair can
return that same durable row to PENDING. No public force-retry/resume API exists.

Worker consumer implementation is **not present** in this repository. The adapter
supports the existing initial job and eventVersion=2 retries with attemptId.
Claim returns a 60-second lease, source storage key, generation=attemptId and
manifest key `<storageKey>.processing/<attemptId>/manifest.json`. Worker must
heartbeat within lease, commit real artifacts/vector generation, then submit a
fenced COMPLETED event with artifactsCommitted, matching generation, pages and
chunks. Completion also checks that manifest exists in S3; the flag alone is
insufficient. Expired leases fail safely, and stale attempts cannot overwrite
current metadata. Exact terminal callback replay is idempotent.

The external worker/vector owner must guarantee staged generation writes and
current-generation-only retrieval; Document metadata fencing cannot stop an
external writer from promoting stale vectors independently. Real parsing,
chunking, embedding and search E2E remain outstanding. No DOCX, full-text reader,
original download, personal library or document deletion is added here.

## Configuration, migration and rollout

Defaults keep features closed:

1. Auth `MANAGEMENT_ACTOR_ENABLED=false`.
2. Tenant `DASHBOARD_ENABLED=false`; configure AUTH_SERVICE_URL,
   DOCUMENT_SERVICE_URL, CHAT_SERVICE_URL and keys before enabling.
3. Chat `FEEDBACK_REVIEW_ENABLED=false`; configure existing Tenant authorization
   URL plus CHAT_REPORTING_TOKEN. Existing Mongo transaction migrations remain required.
4. Document `DOCUMENT_OPERATIONS_ENABLED=false`, `DOCUMENT_REPROCESS_ENABLED=false`,
   `DOCUMENT_WORKER_V2_READY=false`; configure DOCUMENT_REPORTING_AUTH_URL to
   Tenant `/internal/reporting/authorize`, existing DOCUMENT_SERVICE_TOKEN,
   reporting/worker tokens and DOCUMENT_ALLOWED_ORIGINS.

Mongo must support transactions (replica set/sharded deployment). From repository
root, set OPERATIONS_MIGRATION_URI to the **owning service's** database via local
secret configuration, then run:

```sh
node scripts/operations-migrate.mjs document --dry-run
node scripts/operations-migrate.mjs document --apply
node scripts/operations-migrate.mjs document --dry-run
# Change URI to Chat's own database before the next commands:
node scripts/operations-migrate.mjs chat --dry-run
node scripts/operations-migrate.mjs chat --apply
```

Dry-run returns nonzero while indexes are missing. Migration is additive and
does not invent consent, rewrite documents or drop existing job/version indexes.
Retry startup requires its unique partial idempotency index. No real database
migration was executed during implementation.

`infrastructure/operations/compose.yaml` is an optional private-network attachment
for Chat/Document to the existing saas-gateway network. It does not provision
Mongo, Redis, S3 or the missing worker; supply tested dependencies separately.

Enable reads only after contract/permission/privacy checks. Keep worker/reprocess
gates closed until a compatible consumer and real PDF → S3 artifacts → vectors
→ current generation completion have passed. Independently review before rollout.
Rollback closes gates/removes only the added public routes, stops new dispatch
and preserves durable jobs/outbox/audit and user data. Never rollback consent by
setting private records public, remove dedup keys, drop volumes or send v2 events
to a consumer that cannot fence attempts.

## Verification boundary

`npm test`, `npm run typecheck`, and `npm run test:operations` exercise Node
regressions, real Auth/Tenant HTTP APIs, temporary native Mongo replica-set
transactions, Python privacy tests and Java attempt/lease tests. Set
OPERATIONS_PYTHON to an interpreter with Chat's existing `[dev]` dependencies and
JAVA_HOME to JDK 21. The dashboard fixture uses explicitly labelled summary
adapters; object-store checks in Java tests use a fixture. These do not prove
Kong/Redis/S3/real ingestion runtime. The added GitHub workflow is configured but
has not run remotely because this branch has not been pushed.
