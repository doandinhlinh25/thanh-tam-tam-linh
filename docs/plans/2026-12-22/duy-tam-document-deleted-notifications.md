# Plan: document.deleted notification support

Status: APPROVED by user implementation request,2026-12-22. Baseline main31ac1a5; branch feat/duy-tam-document-deleted-notifications-20261222.

## 1. Objective
Consume existing Document deletion events durably and support authorized deletion alerts.
## 2. Scope
Notification/Tenant backend, contract/examples, tests and docs only. Preserve frontend and Document producer. No push/main merge/production deployment requested.
## 3. Verified findings
Document NotificationOutbox already emits document.deleted. Notification event validator/type/message and Tenant context enum accept only three older kinds. Frontend notificationsApi.ts strictly rejects other kinds and NotificationsInboxPanel has only three mappings. Deleted resources must not be re-fetched to authorize a historical alert.
## 4. Design
Add canonical document.deleted across server boundaries and Vietnamese message. Reuse live tenant/course:read and owner-scoped inbox. Add NOTIFICATION_DOCUMENT_DELETED_ENABLED=false: worker still stores/acks deletions, public list/detail/read-state exclude them until clients support the new type. This is necessary backend compatibility for unchanged strict frontend. Bind opaque pagination to visibility mode, accepting legacy four-field cursors only when deletion visibility is off.
## 5. Files
services/notification-service dto/request/notification.request.ts,services/notification.service.ts,repositories/notification.repository.ts,routes/notification.route.ts,index.ts,compose.yaml,.env.example,README.md; services/tenant-service/routes/notification.route.ts; contracts/openapi/notifications.v1.yaml and examples/notifications.v1.json; test/notifications.integration.ts and notifications-config.test.js; plan/handoff/test/review reports.
## 6. Tasks
T1 extend event/type/Tenant validation/message; test source enum and authorization. T2 compatibility flag and owner/visibility-aware reads/cursors; test disabled delivery, enabled list/detail/mark, replay and pagination. T3 contract/docs/examples; verify enum consistency and default-off config. T4 build/typecheck/full npm regression, scope/secret/diff checks and independent review; one local feature commit/evidence. No parallel implementation; independent reviewer read-only.
## 7. Prerequisites
Existing lockfile and native Mongo test fixture; no dependency/schema migration. Docker unavailable locally; Document production code unchanged.
## 8. Verification
npm run test:notifications uses real Notification/Tenant HTTP and native Mongo, with deterministic Auth/source fixtures. Run root config tests,build,typecheck,npm test. Verify allowed/disallowed current user,tenant,course scopes and null-course rejection,revocation,read-state durability,ack replay, strict malformed-event rejection and rolling-flag cursor changes. Confirm git diff outside whitelist empty and actual scope gate.
## 9. Risks
New enum would break existing frontend: default-off public visibility, durable ingestion continues. Never fabricate completed events or bypass active membership because resource is deleted. Keep source credentials,Origin/CSRF,public envelope and dedup semantics unchanged.
## 10. Acceptance
AC1 deletion validates only from Document and drains/acks without blocking later events. AC2 correct safe message,owner-only list/detail/read state when enabled. AC3 live tenant/course/membership/session revocation still enforced; deletion does not require a live document row. AC4 default-off preserves old frontend,filter-bound pagination and old event behavior. AC5 scope/checks/review recorded,no other branches/frontend changes or remote operations.
## 11. Recovery
Disable deletion visibility; stored alerts/read states remain for later use. Revert isolated commit if necessary; do not erase inbox or source receipts.
## 12. Completion
Record tests/review/limitations,feature commit/parent/files and acceptance in handoff and ignored external evidence. Enable visibility only after frontend owner supports the canonical new kind; this task edits no frontend.

Implementation complete. Build, full npm test, typecheck, native notifications (18/18), config (3/3) PASS. Independent review APPROVE; see matching test/review reports and handoff. Local commit evidence records final scope/secret/whitespace checks. No frontend edit, push or merge.

## Authorized integration follow-up

User requested push, PR, independent review, CI verification/fixes and merge to main. Rebased onto main `31ac1a5`, preserving PR #97: document.deleted requires a non-null courseId; private deletion events are rejected and even pre-existing null-course inbox rows remain inaccessible. Tenant and source validation match main unchanged. The invalid private deletion example was removed. The earlier local 18-test evidence belongs to the original baseline; fresh regression and remote CI are being verified on the rebased head. Frontend remains unchanged and visibility defaults off.

Fresh rebased verification: `npm run test:notifications` PASS 19/19; `npm test` PASS exit0; `npm run typecheck` PASS exit0. Actual Bash scope gate, scope inspection and `git diff --check` PASS. No frontend, source DTO, Tenant context or Document runtime diff against main. Remote CI remains required before merge; attach exact head/check/merge evidence externally.
