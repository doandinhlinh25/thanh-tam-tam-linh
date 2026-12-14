# Cook: document tracking and reprocessing

User requested backend-only implementation on 2026-12-06. The core detail,
processing and POST reprocess endpoints already existed from approved operations
Plan T5–T7, so this change completes their tracking/failure/retry information.
It does not introduce a second upload/auth/queue implementation or expand into
the external PDF/vector ingestion engine excluded by that plan.

Branch: `feat/duy-tam-document-tracking-reprocess-20261206`.
Base: `6a05c5702a6c0c368a57094ec0700f84f85fd50f` (PR #28 and underlying PR #27).
Worktree was clean. No frontend, other branches, real .env, migration or
production configuration changed. No commit/push/PR/merge/deployment performed.

## File/task mapping

| Tasks | Changed files | Purpose |
| --- | --- | --- |
| T5–T6 | Document `services/business/DocumentOperationsService.java` | Specific safe errors, tightly scoped attempt/outbox reads, initial job visibility, lease/dispatch/retry-state DTOs, terminal polling and clear old result metadata on accepted retry |
| T7 | Document `services/business/IngestionLifecycleService.java` | Persist per-attempt error/completion counts, genuine monotonic heartbeat stage, initial queued timestamp, consistent lease-expiry terminal metadata |
| T7 | Document `controller/IngestionWorkerController.java` | Strict optional worker heartbeat stage field; old callback overloads remain compatible |
| T11 | Document `services/business/DocumentOperationsMongoTest.java` | Real Mongo state lifecycle, retry/replay/rate/source/gate/projection/lease tests |
| T11 | `test/operations.integration.ts` | Real Tenant POST upload permission, missing CSRF, untrusted Origin and student denial assertions |
| T1/T12 | Existing operations OpenAPI and JSON examples | Complete attempt/processing/worker contracts, explicit state-only retry hints |
| T11/T12 | `.github/workflows/backend-operations.yml`, Document README, architecture guide and handoff/report | Branch CI trigger and worker/runtime/recovery boundary |

## Checks and limits

- `npm run test:operations` uses actual Auth/Tenant HTTP servers and a disposable
  native Mongo replica set, then runs Python and Java suites with fixture URIs.
- `node --test test/operations-config.test.js` verifies existing exact public
  exposure and closed-by-default worker/retry gates.
- YAML/local OpenAPI refs, examples and `git diff --check`; frontend/auth/tenant/
  dependency diff review.
- Final counts are recorded below after the final run. An initial native run
  already passed; final rerun adds explicit stalled-lease and dispatch recovery
  assertions. No failure was hidden or counted as success.

Storage in Java tests is an explicit test adapter. Real Redis/S3/vector/parser/
Kong/browser E2E, Mongo separate-principal isolation, remote CI and independent
review remain unverified. The absent ingestion worker is still a dependency;
do not enable worker-v2/reprocess gates or claim full processing completion from
metadata/adapter tests. No new system/package installation was required.

## Implementation decisions

- No new public route or attempt-history feature was invented; the existing
  detail/processing/reprocess API is completed within the requested scope.
- Read retry hints describe feature/state only; the POST still proves current
  document:upload, Origin/CSRF, source availability, idempotency and rate.
- Lease health does not mutate state on GET; the existing sweeper persists failure.
- Percent progress stays null, not a timer approximation. Page/chunk results are
  unknown after retry until the new completion event commits them.
- Worker stages are optional for compatibility and guarded by the same lease/
  attempt fence. Terminal replay hashing was not changed.
- All schema additions are optional stored metadata; no backfill or new index.

## Final evidence

- Final `npm run test:operations`: PASS, 4/4 groups, 0 failures (68.6 seconds).
- Python suites: 456 passed, 2 skipped (separate Mongo principal credentials not
  configured), one pre-existing FastAPI/Starlette TestClient deprecation warning.
- Java suites: 64 run, 0 failures/errors, 1 skipped Redis runtime test; 63 passed,
  including all 12 document operations Mongo tests.
- Static gateway/feature-gate checks: 2/2 passed. OpenAPI/config YAML, local JSON
  pointers, JSON examples and normal repository diff whitespace check passed.
- Verified no frontend/Auth/Tenant/Chat source or lockfile change; no .env,
  credentials, external package, additional migration or production gate change.
- Initial and final native runs passed; no test failure occurred in this follow-up.
- Bounded backend API/lifecycle work completed. Real ingestion/runtime, remote
  CI and independent review limitations above remain. Branch is local/uncommitted;
  no commit, push, PR, merge or deployment was performed.
