# Tenant activity history backend

Status: IMPLEMENTATION REQUESTED directly by user2026-12-15. Records the concrete
implementation scope, not a separate detailed-plan approval.

## 1. Request

List/search/filter/export activity by actor, course and time. Backend only;
preserve frontend and other branches. No push, PR, merge or production change.

## 2. Verified baseline

Main1631873 fetched. New feat/duy-tam-activity-audit-20261215 worktree. PR44 storage
quota remains on its own branch and is not included. Tenant already writes generic
tenant_write in withTenant transactions. Auth audit has no trustworthy tenant
binding; Document reprocess audit and Chat runtime logs remain service-owned.

## 3. Scope and coverage

Source Tenant only. Preserve legacy events without guessing course/resource
attribution. Enrich new course/member/invitation/tenant events. Do not aggregate
global Auth security history or access another service's database. Do not claim
failed attempts, SMTP success, universal service coverage or tamper-proof storage.

## 4. API

GET /api/v1/tenants/{tenantId}/activity, /activity/{eventId}, /activity/export.
Current active owner/admin, tokenAdmin and matching X-Tenant-Id required. Filters:
literal q on action, action enum, actor userId, optional targetUserId, courseId,
explicit-timezone from/to. Default30-day/max366-day window; page1..10000,
pageSize1..100. Export CSV/JSON <=5000 rows/4MiB without silent truncation.

## 5. Persistence and writes

Extend tenant_audit_logs additively with version/course/resource/target IDs.
withTenant commits audit in the same Mongo transaction as its business work.
Direct authenticated platform Tenant writes and invitation acceptance also log
in their transaction. No request bodies, credentials, names/emails or document
content. Older missing fields remain nullable/version1. New events version2.

## 6. Tasks

T1 New DTO/service/route and scope/export protections. T2 Enrich existing writers
without changing role/course policies. T3 Add isolated CORS/Gateway/OpenAPI and
additive indexes. T4 Unit/contract/native Auth-Tenant tests, full regression.
T5 Self-review fixes, rollout docs and handoff; leave uncommitted/unpushed.

## 7. Security and errors

Trusted identity via existing AuthClient, active Tenant membership before/after
read. Student/lecturer denied tenant-wide history. No service-token browser
override or extra permissions from request IDs. Return safe errors/no-store.
Known user session failure remains401; dependency/credential failures503.
Deleted-course history remains visible to current managers of that tenant.

## 8. Acceptance

Tenant isolation and post-read revocation; stable time/id ordering; literal
search; strict dates/duplicate/unknown query rejection; bounded formula-safe
export; old generic rows retained; audit failure rolls back course mutation;
OpenAPI exact paths/action enum; correct CORS after dotenv; frontend unchanged.

## 9. Migration

Add compound tenant/time, actor/time and course/time indexes. Dry-run/apply via
ACTIVITY_MIGRATION_URI; never backfill unknown historical metadata or drop data.
No migration against real databases in this task.

## 10. Tests

Root npm test includes new test:activity. Unit tests exercise parser, registered
contract and post-read identity/membership changes. Native tests use actual
Auth/Tenant HTTP services and isolated Mongo, including audit validation failure
to prove transactional rollback. Other-language service source is untouched.

## 11. Conventions and branch

Follow repository scout/cook/test/review stages under user's direct instruction,
Node service layout and common existing Tenant envelopes. No new dependency,
delegation, frontend work or remote publication. Keep unrelated work intact.

## 12. Rollout and rollback

Deploy additive code/indexes with ACTIVITY_AUDIT_ENABLED=false; validate API and
DB permissions then enable reads. Structured audit writing is always active
after deployment, like the previous generic audit. Disable read flag for rollback;
retain history. Independent review/live Gateway acceptance before production.
