# PR44 review and migration correction

User requested review and fixes pushed back to the same branch, with frontend
unchanged and no merge. Reviewed initial head27d22d1 against main1631873.
Same-session review; no independent approval is claimed.

## Confirmed defect (Medium)

Location: scripts/storage-quota-migrate.mjs initializeStorage existing-account
fast path. Any existing row returned initialized=true without validating its
initialized flag, tenant identity, integer types, nonnegative counts or arithmetic.
The runtime correctly rejects unready accounts, but the migration's success
report could mislead an operator into enabling quota and blocking uploads.

Reproduced with a native Mongo account initialized=false and with mismatched
used/reserved/allocated totals: new regression failed with Missing expected
rejection before the fix. Existing accounts must never be reset to fix this.

Correction: validate BSON int32/int64 values, safe nonnegative counts, matching
tenant and total arithmetic on both initial and in-transaction reads. Invalid
accounts fail explicitly for offline reconciliation without mutation. The
transaction now reports applied=false when a concurrent initializer already
created the account, rather than incorrectly claiming this invocation applied it.

Regression covers uninitialized/inconsistent accounts, BSON double counters
above2GiB, unchanged invalid metadata and two concurrent initializers producing
exactly one account and one applied=true result. The existing preservation test
now changes used and allocated together, representing a valid live counter update
instead of intentionally corrupting arithmetic while asserting readiness.

## Review and validation

Read storage policy/authorization, ledger transactions, course/private upload
integration, cleanup/refund ordering, migration, public API and gateway paths.
No further confirmed new feature defect identified after this fix. Source-only
scope, default-off rollout, delayed refunds, no TTL refunds and manual ambiguous
allocation reconciliation remain explicit operational boundaries.

Focused native migration/gateway/actual CI-scope regression:11 passed after fix.
Full root npm test/build rerun completed:132 passed,zero failures. Evidence:
.test-data/storage-review-node-full.log. Java sources unchanged in this follow-up; prior native Document
result remains97 total,96 passed,1 isolated-Redis skip.

Remote initial-head CI evidence:
- Auth success: Actions49455690120.
- Gateway success: Actions49455690031.
- Operations failure: Actions49455690034. Python557 passed,2 skipped.
  Java did not start tests: Maven Central returned HTTP429 while fetching the
  Spring Boot parent POM3.5.16. This is a dependency download failure, not a
  failing Java assertion. No unrelated Lavie file was modified.

Decision: feature self-review APPROVE WITH CONDITIONS after correction. Verify
new-head CI, initialize accounts under paused writers and verify real S3/gateway
before enabling. No production action or merge. New-head results must be read
separately; initial-head CI cannot establish that a later commit passed.
