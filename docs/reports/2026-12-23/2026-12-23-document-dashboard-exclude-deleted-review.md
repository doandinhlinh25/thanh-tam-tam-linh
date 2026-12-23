# Review: Dashboard không tính tài liệu đã xóa

- Task ID: `2026-12-23-document-dashboard-exclude-deleted`
- Branch: `fix/document-dashboard-exclude-deleted` (PR #109), HEAD `cbf457b`, base `origin/main` @ `40e37cc`
- Reviewer: independent agent, read-only (no Maven/Docker run)
- Decision: **APPROVE WITH CONDITIONS**

## Summary
The `/internal/reporting/summary` aggregation moved from `DocumentOperationsController` into `DocumentOperationsService.reportingSummary(...)`. The service adds `deletedAt: null` to `$match`. The logic is otherwise unchanged: `tenantId` and trusted `courseId $in`, the `createdAt` window, the facet, the `uiStatus` mapping and `publicDocument`. The controller still does auth, delegation, the body whitelist, limit and date validation, and the double `scopeFingerprint` check, and it builds the same response keys. Correctness is sound. No Critical or High findings.

## Findings (by severity)

### F1 — Low — Concern: the new regression test does not run in CI
- Location: `services/document-service/src/test/java/com/linh/document/services/business/DocumentOperationsMongoTest.java:29-30`, `.github/workflows/ci-required.yml:46`
- Finding: the class runs only when `DOCUMENT_TEST_MONGODB_URI` is set. No workflow sets that variable (`grep` over `.github/workflows` finds no match), so `reportingSummaryExcludesDeletedDocuments` is skipped in CI.
- Impact: CI will not catch a future regression. The only protection is a local run. This is a pre-existing limitation of the suite, not something this PR introduced.
- Evidence: `Assumptions.assumeTrue(uri != null, "NOT RUN: native replica-set URI not configured")`. The handoff reports a local pass, and a local fail when the fix is removed (`expected: <2> but was: <4>`).
- Recommendation: state in the PR body that the test ran locally against a replica set and is skipped in CI. A follow-up can add a Mongo replica-set service to CI.

### F2 — Low — Process: the handoff already has a "Review — APPROVE" section written before independent review
- Location: `docs/handoffs/2026-12-23-document-dashboard-exclude-deleted.md` (section "Review — APPROVE")
- Finding: the review section was written in the same pass as Cook/Test and committed. It is not an independent review.
- Impact: misleading audit trail.
- Recommendation: replace it with this report's decision and link before merge.

### F3 — Low — Suggestion: test gaps
- Location: `DocumentOperationsMongoTest.java:190-217`
- Finding: the test covers DELETING, DELETED (null `fileName`), docs with no `deletedAt` field (live rows), another course, the time window, and empty scope. Three cases are not covered: (a) a row in another tenant with the same `courseId`; (b) an explicit `deletedAt: null`; (c) the controller endpoint's response mapping. The existing controller test covers only `tenantList`.
- Impact: small. The tenant filter is unchanged and the controller now only passes `summary.get(...)` through.
- Recommendation: optionally add an other-tenant row to the same test.

### F4 — Low — Suggestion: the plan text is stale about the CI pin
- Location: `docs/plans/2026-12-23/document-dashboard-exclude-deleted.md` §5 ("không cần pin")
- Finding: a pin was needed because `DocumentOperationsService.java` has its own `linh_blob` pin. The deviation is recorded in the handoff Cook section, which is acceptable.
- Recommendation: none required. Optionally add a note to the plan.

## Verified checks
- **Deletion paths:** course documents become tombstones only in `CourseDocumentDeletion.accept` (`:71-74`). That call sets `status: DELETING` and `deletedAt` in one atomic `updateFirst`, guarded by `deletedAt: null`. `CourseDeletionCleanup` then moves to `DELETED` only for rows that already match `deletedAt $ne null` (`:58`, `:145-160`). No other code sets DELETING/DELETED on the `documents` collection, and nothing hard-deletes from it.
- **Legacy docs:** Mongo's `{deletedAt: null}` matches both a missing field and an explicit null, so legacy and live rows are still counted. This matches `list`/`detail` (`DocumentOperationsService.java:112,121`).
- **Personal documents:** they live in `personal_documents` (`PersonalDocumentService.FILES`), not in `documents`. They were never part of this summary and are unaffected.
- **Tenant isolation and auth:** the filter still has `tenantId` plus the `courseId $in` taken from the Tenant-authorized scope. All controller guards are kept and nothing new is exposed.
- **Response shape:** the keys are unchanged (`total` Long, `byStatus` with four keys, `recentDocuments` via `publicDocument`, `scopeFingerprint`, `asOf`). Tenant `services/tenant-service/routes/reporting.route.ts:84-94` requires the `byStatus` values to sum to `total`. That still holds because both come from the same filtered `counts`. `contracts/openapi/dashboard.v1.yaml` leaves `documents.values` open, so no contract change is needed.
- **Spring wiring:** the controller has a single constructor `(DocumentOperationsService, ReportingAuthorizationGateway, @Value String)`. No remaining references to `mongo`, `Aggregation` or `MongoTemplate` in the controller. The only other caller is the test (`:227`), and it was updated. The service already injects `MongoTemplate` and imports `Aggregation`, `Instant` and `java.util.*`.
- **CI pin:** `git hash-object --no-filters .github/scripts/check-auth-scope.sh` = `344145c2d1011c095f1ceaf1f4ebcb6004974787`, which matches `auth-features.yml:60`. `git ls-files --stage` for the service file gives `100644 b9f5f55396217d8ca2730b31b711e5e652f159bb 0`, which matches the pin. `git diff --no-renames --name-only origin/main...HEAD | bash .github/scripts/check-auth-scope.sh` exited 0. The new pin is narrow: one exact blob, regular file, clean worktree. It follows the existing pattern.
- **Scope:** 3 Java files, 2 CI files, 2 docs. No debug leftovers or formatting churn.

## Acceptance criteria
| AC | Status | Basis |
| - | - | - |
| AC1: deleted docs not in `total`/`byStatus` | Verified (code) and reported pass (local test) | `$match ... deletedAt: null` before `$facet` |
| AC2: `recentDocuments` excludes deleted docs | Verified (code) and reported pass | the same `$match` feeds both facets |
| AC3: no regressions in Document tests | Reported pass (243 run, 0 fail, 43 skipped), not re-run by reviewer | handoff Test section |

## Test evidence assessment
The new test asserts the exact `total`, `byStatus`, the set of recent IDs and non-null `fileName`. It would fail if the `deletedAt` condition were removed, and the handoff reports that failure was observed. The evidence is local only (see F1). The reviewer ran no Maven.

## Remaining risks
- Dashboard numbers drop by the count of tombstoned docs. This is intended.
- No e2e check through tenant-service or Kong.

## Conditions
1. Replace the self-written Review section in the handoff with this decision (F2).
2. In the PR description, note that the Mongo test runs only locally and is skipped in CI (F1).
