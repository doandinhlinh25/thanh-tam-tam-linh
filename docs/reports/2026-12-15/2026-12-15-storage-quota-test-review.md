# Storage quota test and self-review

Base1631873, local branch feat/duy-tam-storage-quota-20261215. Source-only backend
feature; no dependency changes. User directly requested implementation.

## Requirements and evidence

| Acceptance | Result |
| --- | --- |
| Report source bytes per tenant | GET storage controller; owner/admin checked before/after snapshot; HTTP regression passes |
| Current Tenant maxStorageMB governs uploads | Dedicated service policy; no client-supplied limits; real Tenant HTTP test passes |
| Concurrent upload cannot exceed limit | Native Mongo multi-thread test grants one60-byte reservation at100-byte cap |
| Retry does not double count | Native reserve/commit/release test and private actual-upload same-key replay pass |
| Do not refund failed/partial S3 delete | Actual private lifecycle with fixture failing cleanup retains bytes; confirmed cleanup refunds once |
| Lowered quota and readiness failures | Native lower-limit/corrupt/missing account tests pass; deletion remains possible |
| Existing files counted | Node native migration tests count course/private/DELETING, omit DELETED; reject bad byteSize; no live-account reset |
| Frontend and other features preserved | No apps/Auth/Chat/Retrieval diff; existing Document/Node tests pass |

## Actual checks

- `npm test`:132 passed across root/shared/platform/Auth/Actor/Tenant-Course suites;
  build included. Evidence:.test-data/storage-node-full.log.
- `npm run typecheck`:passed. Evidence:.test-data/storage-typecheck.log.
- `node --test test/storage-quota-migration.test.js test/operations-config.test.js test/tenant-course-contract.test.js`:11 passed after final fixes.
- `node node_modules/tsx/dist/cli.mjs --test --test-concurrency=1 --test-name-pattern='storage policy' test/operations.integration.ts`:1 passed; real HTTP/Auth/Tenant and native isolated Mongo.
- Full `mvn -B -ntp -f services/document-service/pom.xml test` with JDK21 and
  DOCUMENT_TEST_MONGODB_URI for isolated native Mongo7.0.24:97 tests,96 passed,
  zero failures/errors,1 skip. Existing Redis test skipped because no isolated
  Redis port configured. Evidence:.test-data/storage-native.log/storage-java.log.
- Whitespace/diff scope reviewed; no paid service, real migration or deployment.

The ignored harness only creates a disposable loopback Mongo replica set and
sets DOCUMENT_TEST_MONGODB_URI/JAVA_HOME. It does not configure real databases.
S3/Redis and policy I/O boundaries are mocked/fixture-controlled in Java tests;
the separate Tenant authorization test uses actual services. No remote CI result
or live S3/gateway E2E is claimed for this unpushed branch.

## Confirmed issues found and resolved

1. Spring raw Document lookup converted24-hex tenant keys to ObjectId. Fixed
   stable tenant: account prefix in both runtimes; native tests now pass.
2. Tenant with missing persisted quota could throw500. Missing/invalid policy now
   yields explicit503; test fixture supplies actual valid quota instead of
   relying on defaults in lean/raw data.
3. Kong regex must use the repository's accepted ~/path$ form, not ~^/path$.
   Corrected and exact-route/schema regressions pass.
4. Expanded scope script crossed the Windows Git Bash command boundary. Removed
   redundant patterns and combined only StorageQuota test patterns; actual
   allowed/denied-file regression passes without weakening unrelated Tenant gates.
5. Uncertain Mongo insert must retain source and reservation with quota enabled.
   Added targeted regression; feature-off cleanup behavior retained. Reservations
   have no unsafe timeout refunds. Metadata malformed types fail initialization.

## Decision and limits

Self-review: no unresolved confirmed feature defect found. APPROVE WITH CONDITIONS
for rollout, not unconditional production approval. Initialize all accounts with
writers paused, configure DB permissions and Tenant origin/credential, validate
real S3 cleanup/gateway, obtain independent review before enabling. New tenants
require empty-account initialization. Source-only accounting excludes derived
artifacts/backups. No course-delete workflow or automatic orphan reconciliation
is added; ambiguous allocations remain charged for safe offline reconciliation.
Frontend unchanged. Work is uncommitted/unpushed; no PR or merge performed.

Final cross-runtime review also found JS-number counters above2GiB serialize as
BSON double by default, which the Java integer ledger correctly rejects. The
migration now writes explicit BSON int64 counters. Added a native3GB regression
asserting Mongo $type=long; the final11-test focused suite passed after this fix.
