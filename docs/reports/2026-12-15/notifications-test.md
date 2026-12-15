# Notifications — local test evidence

Follow-up PR #48 fixes: final full Node/build regression **144 passed**, dedicated
Notification suite **12 passed**, workspace typecheck passed. See
[review/fix report](pr48-notifications-review-fix.md). Initial results below are
preserved as the implementation baseline.

Tested local uncommitted branch `feat/duy-tam-notifications-20261215`, base main
`1631873`, 2026-12-15. No remote CI result is claimed.

| Command/check | Result |
|---|---|
| `npm test` (final full run) | **142 passed**, no failures/skips; includes workspace build, root/config, existing Auth/Tenant/Actor suites and 10 Notification native tests |
| `npm run typecheck` | Passed all workspace typechecks |
| `npm run test:notifications` | **10 passed**, real Mongo 7.0.24 replica set and real Notification/Tenant HTTP boundary |
| Gateway/config regression | 16 passed in targeted configuration run; new Notification cases also included in full root run |
| Java with native Mongo | **92 tests, 0 failures/errors, 1 existing Redis-dependent skip** (91 passed), JDK21/Mongo7 replica set, 19.490 seconds |
| `git diff --check` | Passed; no frontend path changes |

The initial build failed on TS2742 inferred Mongo types; explicit row return types
fixed it. Subsequent full build/typecheck and tests passed. No failed checks were
removed, weakened or skipped to obtain the final results.

Native Notification tests cover:

- Duplicate delivery after source ack failure, multiple pollers, stable readAt.
- Owner isolation, unread filter/toggle, cursor stability/filter binding, invalid
  query/body identity fields and denied scopes.
- Session/Origin/CSRF and late revocation; wrong service credential remains a
  dependency failure rather than pretending the browser session expired.
- Pending invitation access without membership; revoked invitations hidden.
- Actual create/resend service methods, Auth recipient binding, SMTP failure
  rollback/revocation and safe event projection without acceptance tokens.
- Source transaction rollback, source credential rejection, malformed event types
  and dates; real additive index migration/partial-index readiness rejection.

External Auth identity/provisioning and SMTP transport are explicit test doubles.
Document delivery HTTP is a source fixture here; separate Java tests exercise
actual Document Mongo transactions, terminal replay, rollback on outbox failure,
source pending/ack/credential handling and private-document lease expiry.

Java harness starts a disposable replica set and sets DOCUMENT_TEST_MONGODB_URI
to local `/document_sandbox` before running Maven with JDK21. The harness and raw
console logs are ignored under `.test-data/`. No real database, mail recipient or
service secret was used. No Docker/live worker/vector/S3/Notification gateway E2E
or deployed-service readiness is claimed.

The existing Redis-dependent skip requires its dedicated Redis fixture; Mongo
source tests did run, including 15 course Document operations tests and 11 private
document tests. Source feed/credential/idempotent ack and private expired-lease
notification tests were included in the final Java run.
