# Storage quota backend handoff

User Nguyễn Duy Tâm requested implementation of storage usage reporting, upload
limits and refunds on deletion. Backend only; preserve frontend and unrelated
work. Branch feat/duy-tam-storage-quota-20261215 from main1631873. No commit,
push, PR, real-data migration or deployment in this task.

Plan: docs/plans/2026-12-15/storage-quota.md.
Architecture/enablement: docs/architecture/storage-quota-v1.md.
Contract/examples: contracts/openapi/storage-quota.v1.yaml and corresponding JSON.

## Implementation

Tenant adds Document-credential-only policy lookup and current owner/admin
authority endpoints. Document owns transactionally serialized storage_accounts/
storage_entries. Course/private upload reserve before S3; commit moves reserved
to used after metadata. Private durable cleanup releases storage only after S3
prefix cleanup confirms completion; duplicate release is harmless. Byte limits
cannot come from browser input. GET tenant storage reads totals under current
owner/admin session and matching selected tenant, rechecking after read.

Storage policy HTTP has3s connect/read bounds and redirects disabled. Internal
credential faults map to dependency failure rather than logout. Feature defaults
off; missing/uninitialized/inconsistent accounts deny new uploads. Offline
initialization counts legacy sources conservatively and never resets accounts.
One MB means1048576 bytes. Storage means original source files, not vectors,
derived chunks, replicas or backups. All new collections stay in Document DB.

## Verification and fixes

- Root npm test:132 passed, build included. npm run typecheck passed.
- Final migration/gateway/scope regressions:11 passed.
- Native real Auth/Tenant storage policy test:1 passed.
- Document full Maven suite on isolated Mongo7 replica set/JDK21:97 total,
  96 passed,1 skipped (isolated Redis endpoint not configured).
- Native migration dry-run/apply/idempotency/empty-tenant checks passed; source
  tests persist in test/storage-quota-migration.test.js, not just ignored harness.
- Tests exposed Spring implicit24-hex ObjectId conversion: account keys now use
  tenant: prefix in Java and Node. Missing legacy Tenant quota now returns503,
  never500 or an invented default. Strict migration rejects string byte sizes.
- Final cross-runtime review corrected migration counters to explicit BSON int64,
  including totals above2GiB; native3GB type regression passes in final11 tests.
- Fixed Kong route schema to the project's ~/...$ form; exact path regression
  follows the gateway's prefix anchoring convention. CI allowlist narrowed and
  shortened for Windows Bash command limits; actual-scope regression passes.
- Review retained uncertain source writes/reservations rather than risking
  deletion of committed objects or premature refunds. Feature-off upload behavior
  remains covered by existing tests. No frontend/Auth/Chat/Retrieval source edits.

## Operational boundaries

Pause uploads/cleanup, dry-run then initialize each tenant including empty/new
ones, configure DOCUMENT_STORAGE_TENANT_URL and existing Document credential,
verify S3 cleanup before enabling DOCUMENT_STORAGE_QUOTA_ENABLED. Runtime needs
read/write access to the two new collections; migration principal creates indexes.
Do not automatically reset a previously initialized account after unmetered
writes while disabled. Reconcile first with writers paused.

Course deletion is not an existing API; this task does not add that workflow.
Refund is wired to actual existing private deletion and failed/loser course
upload cleanup. Uncertain/crashed orphan reservations remain charged for offline
operator reconciliation; no unsafe TTL refund or generic orphan deletion engine.
No real S3/Redis/Kong Docker E2E claimed; external I/O in native quota tests is
explicitly fixture-controlled. Keep disabled until operational checks pass.

## Self-review

No remaining confirmed defect identified in the implemented scope after the
fixes/tests above. APPROVE WITH CONDITIONS for rollout: initial accounting,
credentials/DB grants, actual S3/gateway acceptance and independent review.
Same-session self-review does not establish production readiness. No merge.

## Publication authorization

User subsequently requested commit/push and PR creation into main on2026-12-15.
Publish this scoped feature branch with the recorded test evidence and rollout
boundaries. No merge or production migration/deployment is authorized here.

## PR44 review follow-up

User authorized fixes and push back to the same branch. Native reproduction
confirmed migration incorrectly marked an existing unready account as ready.
Fixed readiness checks and concurrent initialization applied status, preserving
live counters. Focused11-test native suite passes; full npm test/build rerun132
passed. Initial-head Auth/Gateway CI pass, Python557 pass/2 skip; Operations
Java was blocked by Maven Central429, not a Java assertion failure. See
docs/reports/2026-12-15/2026-12-15-pr44-review-fix.md. Frontend/other branches and
unrelated Lavie files unchanged; no merge.
