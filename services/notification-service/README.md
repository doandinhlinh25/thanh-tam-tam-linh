# Notification service

Backend inbox for document processing completion/failure, deletion and tenant invitations.
Uses MongoDB; owns its database and never queries Auth/Tenant/Document databases.
Frontend is unchanged and must explicitly adopt these APIs later.

## Public contract

- GET `/api/v1/notifications?limit=20&unreadOnly=true&cursor=...`
- GET `/api/v1/notifications/{notificationId}`
- PATCH `/api/v1/notifications/{notificationId}` with `{ "read": true }` or false

All require tokenAdmin session cookie. PATCH additionally requires an approved
exact Origin and session-bound X-CSRF-Token. Browser identity/recipient/tenant
cannot be selected through request body or query. IDs are 64-character hashes.
The shared successful/data/error envelope is used; responses are no-store.

Rows sort by creation time then ID descending. Pagination is owner/filter-bound;
permission filtering may produce a short or empty page with nextCursor. Continue
until null. Read is idempotent and replay never resets readAt. There is no global
unread-count, mark-all or streaming API in this increment.

See [OpenAPI](../../contracts/openapi/notifications.v1.yaml) and
[JSON examples](../../contracts/examples/notifications.v1.json).

## Runtime and credentials

Copy `.env.example` to a local `.env` and provide real connection values outside
Git. Flags default false. Set allowed origins to exact frontend origins. Service
URLs are HTTP(S) origins without a path; use actual internal ports for your setup.
The examples use port 8080 for the shared Docker topology.

| Notification env | Owning source config | Purpose |
|---|---|---|
| TENANT_NOTIFICATION_TOKEN | Tenant NOTIFICATION_SERVICE_TOKEN | Context, source pending/ack |
| DOCUMENT_NOTIFICATION_TOKEN | Document NOTIFICATION_SERVICE_TOKEN | Document source pending/ack only |
| TENANT_SERVICE_URL | Tenant internal origin | Reuses Tenant's existing AUTH_TENANT_TOKEN to Auth |
| DOCUMENT_SERVICE_URL | Document internal origin | Source delivery only |
| MONGODB_URI / MONGODB_DATABASE | Notification-owned Mongo deployment/database | Durable inbox |

Generate separate tokens of at least 32 characters. Do not reuse browser JWTs,
CHAT_SERVICE_TOKEN, Document worker tokens or Auth credentials. No new Auth
credential or direct Auth access is required for Notification. Internal endpoints
are not routed through Kong; keep service networks private.

## Authorization

Tenant's new internal context endpoint uses the existing Auth identity and CSRF
middleware. Course notifications reuse `CourseService.canAccessCourse` with
course:read. Owner-only private-document alerts require active tenant membership.
Pending invitation alerts require the exact provisioned recipient, active tenant,
pending status and unexpired invitation; membership is not required to see an
invitation. Revoked/accepted/expired invitations disappear from accessible inbox
results. Platform admin does not bypass inbox ownership.

Current authority is checked after reads and before/after a read-state update.
These are final checks, not a distributed lock against a revocation occurring
after the last check. A failed final write check can leave an authorized-at-write
read-state change committed while returning an error; retry/re-read is safe.
Wrong browser session returns 401; wrong upstream service credential becomes 503.
Dependency responses are bounded to 64 KiB and four seconds, with no redirects.

## Source integration and delivery

Tenant records a source event and recipient binding after successful invitation
email delivery, within one Mongo transaction. Failed SMTP revokes the invitation
and creates no event. Resend creates a new invitation and event; the revoked old
invitation is no longer accessible. Existing Auth provisioning and email/token
acceptance remain unchanged; the inbox never contains the acceptance token.

Document records events in the same transaction as accepted COMPLETED/FAILED
terminal transitions or processing lease expiry, for course and private documents.
Recipients are original uploaders/private owners, not every course member or an
arbitrary retry requester. Existing manifest/lease/attempt checks remain in force.
Legacy records without a valid account owner do not produce alerts. No PDF/vector
engine is implemented or simulated by this feature.

Source-owned `notification_outbox` persists unsent rows. Every five seconds a
single local worker polls at most 10 Tenant events then 10 Document events. It
inserts each into Notification with majority write concern before source ack.
SHA256(source:event.id) makes retries/multiple pollers idempotent. Crash after
inbox insert but before ack can redeliver; it cannot reset the read state. No
lease or cursor is needed for this small bounded, idempotent feed. Poll cycles do
not overlap inside a process. A failed source does not prevent polling the other.

Outages are retried on the next cycle with a safe source-only log. Malformed or
persistently failing oldest events remain pending and can block their batch:
monitor `NOTIFICATION_DELIVERY_DELAYED` and inspect/repair the owning source's
outbox; no silent drop, automatic dead letter or retention purge is implemented.
The guarantee starts when the outbox transaction commits. SMTP is an external
side effect: interruption after mail delivery but before that transaction has no
cross-service exactly-once guarantee. No backfill is claimed for that window or
events before source flags were enabled.

## Rollout and rollback

1. Configure the three Mongo databases, exact internal origins and paired tokens.
2. Apply additive indexes using `scripts/notification-migrate.mjs`; set explicit
   NOTIFICATION_MONGODB_URI, TENANT_MONGODB_URI and DOCUMENT_MONGODB_URI, each with
   its owning database in the URI. Dry-run is default; `--apply` creates indexes.
   All three URI database names are validated before any DDL. Exit 0 means all
   required indexes are ready, exit 2 means migration is required, and exit 1
   means invalid configuration or a migration/storage error. Origin-only URIs are
   rejected; no fallback to Mongo's default database.
3. Deploy compatible Tenant/Document and Notification services; then set
   NOTIFICATION_EVENTS_ENABLED=true separately in both source services.
4. Set NOTIFICATION_WORKER_ENABLED=true, verify queue draining; then enable
   NOTIFICATIONS_ENABLED=true and perform real gateway/Tenant/worker acceptance.

Source transactions require Mongo replica sets. Migration rejects hidden, partial,
sparse, TTL, unique or differently collated conflicting readiness indexes. No data
rewrite. Startup also ensures the inbox owner/time index when runtime is enabled.
Use the dedicated service compose or the existing Node compose (loads local env).
Document's operations compose already loads its local env file.

Rollback disables Notification API/worker flags and optionally source event flags;
leave durable rows intact for later replay. Do not delete Mongo collections or
mark events sent as a rollback shortcut. No live migration/deployment was executed.

## Verification

`npm run test:notifications` exercises actual HTTP Notification/Tenant and Mongo
replica-set behavior, with external Auth identity/SMTP/Document delivery fixtures.
Java native tests separately exercise real terminal/outbox transactions. Root
`npm test`, `npm run typecheck`, and backend operations CI include these suites.
This does not certify live ingestion, real email delivery or Notification Kong E2E.


## Document deletion alerts

Document already publishes `document.deleted` in its transactional outbox for the
uploader/owner. Notification now validates, stores and acknowledges that event
with the same majority-confirmed deduplication as processing events. Replay never
resets read state. Public metadata uses canonical type `document.deleted` and
message `Tài liệu đã được xóa`; no document text, filename or browser credential
is copied into the notification. Tenant reuses current `course:read` for course
alerts. Deletion events require a non-null courseId; private deletion events are
rejected, consistent with the current main contract. A live document row
is not required after deletion. Inactive tenant/course, dropped enrollment,
revoked membership or session still remove access under the existing policy.

The current frontend strictly accepts three older kinds. To preserve it,
`NOTIFICATION_DOCUMENT_DELETED_ENABLED=false` is the default: deletion events
are still durably ingested/acked, but public lists filter them before pagination
and detail/read-state routes return404 for them. Other event types continue to
flow, even if a deleted event preceded them in the source batch. There is no
request parameter to override this server setting.

For a rolling backend upgrade, pause all old Notification workers first, deploy
Tenant's expanded context validator, replace every Notification reader/worker,
then resume ingestion. Old reader versions do not know the new visibility filter
or cursor format; do not let a new worker insert deletions while old readers still
serve traffic. Source outbox rows remain pending during the pause and replay safely.
The visibility flag protects current frontend clients on the upgraded backend;
it does not retrofit old backend binaries.

After the frontend owner supports the new canonical kind and rendering, set
`NOTIFICATION_DOCUMENT_DELETED_ENABLED=true` in the real environment outside Git.
This task changes no frontend files or actual .env secrets. Turning visibility
off again retains all stored alerts/read states. Cursors bind the visibility mode;
restart paging after a mode change. Existing four-field cursors remain accepted
while the mode is off; new cursors are opaque and include the mode. No data/index
migration, new service credential, public route or Document producer change is
required.
