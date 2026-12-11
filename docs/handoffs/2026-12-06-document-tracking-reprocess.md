# Handoff: document tracking and reprocessing

## Cook

- User requested the document tracking/reprocessing feature, backend only.
  Continues approved operations Plan T5–T7/T11–T12; existing endpoints, auth and
  queue control are reused rather than duplicated.
- Branch `feat/duy-tam-document-tracking-reprocess-20261206`, base `6a05c57` (PR #28).
  Baseline tree clean; older PR branches and other contributor worktrees untouched.
- Completes safe failure details and per-attempt counts/timing, initial job view,
  lease health, worker-reported monotonic stage, dispatch delay reporting and
  configuration/state retry hints. Clears stale metadata on retry.
- Session/tenant/course authorization, mutation CSRF, idempotency, transaction,
  rate limit and worker-generation fences remain in use. No new credential/index.
- [API/lifecycle guide](../architecture/document-tracking-reprocess-v1.md) and
  [Cook report](../reports/2026-12-06/2026-12-06-document-tracking-reprocess-cook.md).
- Frontend unchanged; no commit/push/PR/merge/deployment or production gate changes.
- Real ingestion consumer and vector writer remain external dependencies. Local
  fixture results do not prove actual PDF processing or Kong runtime integration.
- Final evidence: native operations 4/4; Python 456 passed/2 skipped; Java 63
  passed/1 skipped, including 12/12 document operations Mongo tests; static
  gateway 2/2. OpenAPI/config/examples/local refs and whitespace checks passed.
- All changes remain uncommitted locally; no failed check or skipped test counted
  as passed. Detailed skip/runtime limits are recorded in the Cook report.
