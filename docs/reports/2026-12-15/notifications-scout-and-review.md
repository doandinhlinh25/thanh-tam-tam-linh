# Notifications — discovery and implementation self-review

This records the pre-publication implementation review. Subsequent authorization,
PR #48 and confirmed fixes are recorded in
[the follow-up review](pr48-notifications-review-fix.md).

Request: document processing complete/failed, invitation alerts, inbox and read
state. Direct implementation requested; backend only, frontend unchanged.

Base: main `1631873`, explicitly fetched with
`git fetch origin refs/heads/main:refs/remotes/origin/main` (the checkout's ordinary
fetch refspec tracks a feature branch). New branch:
`feat/duy-tam-notifications-20261215`. No commits or push performed.

## Verified discovery

- `services/notification-service/index.ts` was health-only; package had no Mongo,
  mailbox routes or delivery worker. Its DBML was a placeholder.
- Tenant `MembershipService.createInvitation` provisions via Auth, sends SMTP and
  revokes pending invitation on failure; resend delegates to create.
- Document `IngestionLifecycleService` and `PersonalDocumentLifecycle` verify
  worker attempt/lease/manifest and commit terminal transitions in Mongo
  transactions. Existing retry/ingestion queues are not notification queues.
- Tenant has reusable session/CSRF middleware and
  `CourseService.canAccessCourse`; no reimplementation was needed.
- Direct implementation request controls progression through discovery/design/
  plan/implementation/test/review; no invented separate plan approval.

## Design and diff review

Source-owned Mongo outboxes plus bounded HTTP polling were selected over adding
a new broker consumer. Notification never queries another service's DB. Delivery
ack follows majority-confirmed idempotent inbox insertion; source retries cannot
reset read state. Only source event metadata is stored; no invitation token,
JWT, CSRF, source file path, failure trace or extracted document text.

Course and private processing terminal callbacks/lease expiry atomically enqueue
events with their business change. Invitation recipient binding/outbox commit
after SMTP success. Existing email acceptance, processing checks, source APIs and
frontend behavior remain. Read-state writes use current session-bound proof and
owner checks; each read response rechecks current membership/course/invitation.

The actual tracked and new-file diff was reviewed, including configuration,
OpenAPI, examples, additive migration, source lifecycle changes and test coverage.
Source code changes are limited to Notification and its Tenant/Document adapters;
frontend and other authors' branches remain untouched.

## Confirmed defects corrected during implementation

- Build: inferred exported Mongo return types were not portable for declaration
  emission; replaced with explicit NotificationRow/list return types. Build and
  typecheck now pass.
- Boundary validation: regex checks could coerce non-string event IDs; type checks
  now reject arrays/non-strings. Impossible calendar dates are rejected.
- Failure mapping: missing session/Origin/CSRF and wrong upstream credentials now
  have distinct intended HTTP/code semantics. Stream timeout is mapped to 504;
  null/malformed response envelopes are sanitized. No secret logging added.
- Source pending validates an actual empty JSON object. Additive index readiness
  rejects partial/hidden/sparse/TTL/conflicting definitions rather than assuming a
  name match is sufficient.

Native tests verify these relevant boundaries. Re-review found no additional
confirmed High/Critical defect. This is self-review, not independent approval.

## Concerns and limits

- Notification-specific real Kong/real Auth/SMTP/live worker E2E remains a rollout
  validation task; structural and native adapter results are not proof of that.
- SMTP is external: interruption after mail delivery but before recipient/outbox
  commit has no distributed exactly-once guarantee. Only committed events are
  replayed; old records are not backfilled.
- Invalid oldest source events can delay their bounded batch; monitor safe
  delivery-delay logs and repair at the owning source. No automatic discard or
  retention policy has been added.
- Final authority checks do not lock distributed state. A read-state mutation can
  commit before a later revocation check fails; retries remain idempotent.
- Generic alerts persist as history; document content itself is never delivered.
  Access still requires current scope, and actual navigation APIs enforce their
  own document permissions. No global unread count, mark-all or realtime channel.

Decision: **APPROVE WITH CONDITIONS** for later publication/review. Keep flags off
until credentials, source/inbox indexes and real environment integration have
been validated. No live migration, deployment, push, PR or merge in this task.
