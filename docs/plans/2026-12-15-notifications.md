# Notifications — IMPLEMENTATION REQUESTED

Direct user request: implement document completion/failure and tenant invitation
notifications, inbox and read status. Backend only, frontend unchanged, no push.
This direct instruction controls execution across workflow stages; no separate
plan approval or independent reviewer is claimed.

Base main `1631873`; branch `feat/duy-tam-notifications-20261215`.

Verified: Notification is a health-only Node skeleton. Tenant provisions invitation
recipients via Auth and sends email; Document has transactional terminal worker
events and lease expiry. No notification queue or broker consumer exists.

Chosen design: source-owned Mongo outboxes, HTTP polling with bounded batches and
ack only after durable idempotent insertion in Notification's own Mongo database.
No cross-service DB access, new broker or direct Auth database access. Delivery is
at least once, with a unique source/event ID making inbox creation idempotent.
Existing invitation email behavior stays; a notification contains no invite token.

1. Notification owns inbox schema/indexes, bounded list/detail/read toggle APIs.
2. Tenant internal notification context reuses Auth session/CSRF and existing
   CourseService.canAccessCourse. Pending invitation recipient may read without
   membership; expired/revoked/accepted invitations stop authorizing the alert.
3. Tenant invitation success atomically records recipient ID and a durable event;
   no event for failed mail. Document terminal transitions/lease expiry record
   events within their transaction for the original uploader.
4. Source pending/ack endpoints use separate service credentials, retries persist
   in outbox, no browser proof or secrets in payloads/logs.
5. Public reads recheck current authority, owner scope, and permission-filtered
   pagination. Read toggles require exact Origin and session-bound CSRF.
6. Feature flags default off, additive indexes, explicit env/compose/gateway/API
   contracts and rollout docs. Existing APIs and all frontend remain unchanged.
7. Native Mongo/HTTP tests cover dedup/retry/isolation/read status/revocation and
   producer transaction behavior. Run root build/typecheck/test and Java checks.

Scope: inbox only, no SSE/websocket, push/SMS, preference UI or historical backfill.
No live data migration, deployment, commit or push authorized for this task.
