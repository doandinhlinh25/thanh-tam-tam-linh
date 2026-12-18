# Tenant storage quota backend

Status: IMPLEMENTATION REQUESTED directly by user2026-12-15. This record describes
the bounded implementation, not a separate detailed-plan approval.

## 1. Request

Implement tenant storage reporting, upload quota and refunds when files are
deleted. Preserve frontend and unrelated features. No push or merge requested.

## 2. Verified base

Main1631873; fresh feat/duy-tam-storage-quota-20261215 worktree. Tenant already
owns maxStorageMB, Document owns both course source files and private files.
Private deletion already has durable S3 prefix cleanup; course deletion is not
an existing capability. Prior worktrees and their uncommitted reports preserved.

## 3. Scope

Original-source bytes across both libraries,1 MB=1048576 bytes. Exclude vector
indexes, derived artifacts, object-store overhead/backups. Refund existing
private delete paths only after cleanup confirms completion. Do not introduce a
course delete/restore workflow or alter frontend while implementing storage.

## 4. Contracts

Tenant internal Document-only POST storage/policy and storage/authorize. Public
Document GET /api/v1/tenants/{tenantId}/storage, owner/admin only. Additional
upload errors409 STORAGE_QUOTA_EXCEEDED,503 storage policy/account readiness.
Current session, active tenant/membership and exact selected tenant are checked;
no browser-provided limits or actors. OpenAPI/examples supplied.

## 5. Data ownership

Document storage_accounts and storage_entries own counters/reservations, Mongo
transactions serialize per tenant. Tenant remains sole policy authority and
Document calls it over bounded HTTP with its existing service credential.

## 6. Implementation tasks

T1 Tenant policy/authority route + HTTP tests. T2 StoragePolicyGateway,
StorageQuotaService, public controller/CORS and gateway read route. T3 Integrate
course/private reserve before S3, commit after metadata, cleanup refunds.
T4 Paused-writer additive legacy initialization script and tests.
T5 Native transaction/concurrency/deletion/HTTP and Node regression. T6 Docs,
configuration, CI scope and read-only review; fix confirmed feature findings.

## 7. Authorization and failure handling

Reuse Auth identity/Tenant membership, existing upload CourseService policy and
private cleanup leases. Student/lecturer cannot inspect tenant-wide totals.
Wrong credentials/dependency failure never become false SESSION_INVALID.
Retain uncertain S3/Mongo writes as reserved bytes; never expire/refund them by
TTL or pretend a logical deletion removed bytes. Repeat release is idempotent.

## 8. Acceptance checks

Real Mongo: shared course/private limit, same-entry replay, reserve/commit/release,
concurrent uploads, lower limit, uninitialized/corrupt account denial and privacy.
Real existing private lifecycle with fixture S3: failed cleanup retains quota,
successful cleanup refunds once. Upload unit tests: deny before S3, retain on
ambiguous writes, preserve feature-off compatibility. Real Auth/Tenant HTTP:
Document-only policy, active owner/admin, revocation, malformed input denial.

## 9. Migration

Pause all upload/cleanup writers, dry-run then explicitly apply per tenant,
including empty new tenants. Existing initialized accounts are never reset.
Legacy invalid metadata blocks initialization. Migration is not run on real data.

## 10. Verification

Root npm test/build/typecheck, Node migration integration and gateway/scope tests;
full Document Maven suite on native isolated Mongo replica set with JDK21.
External S3/Redis/HTTP boundaries may use explicit fixtures. No claim of live
provider/gateway Docker E2E; skipped checks reported separately.

## 11. Branch and skills

Backend scoped work, repository scout/cook/test/review conventions. User's direct
implementation instruction controls this task. No delegation or new dependency.
Keep changes local until separate push authorization.

## 12. Rollout and rollback

Feature defaults off. Initialize accounts under paused writers, configure Tenant
origin/DB permissions, verify service connectivity and S3 cleanup, then enable
after operator approval. Disable with writers paused for rollback; reconcile
again before later enablement if unmetered writes occurred. Never reset a live
ledger to zero or run destructive changes against user data.
