# AI usage reporting — local verification

Subsequent PR #49 review/fix run: **580 Chat tests passed, 2 existing skips**,
48.93 seconds. See [post-publication report](pr49-ai-usage-review-fix.md). The
implementation baseline below is preserved; fixes changed Python report type
guards and regression cases, not Node/Java source or enforcement.

Branch `feat/duy-tam-ai-usage-reporting-20261215`, base fresh main `c33e144`.
The work was verified locally; no remote CI or production acceptance claimed.

| Check | Evidence/result |
|---|---|
| Full Node regression | `npm test`:131 passed, no failures/skips; includes build and existing root/Auth/Tenant suites |
| Final build/typecheck | `npm run build` / `npm run typecheck`:passed after legacy quota correction |
| Full Operations integration | `npm run test:operations`:7 passed, no failures/skips, 90.166 seconds |
| Full Chat native Mongo | Included in final Operations:574 passed, 2 existing skips, one existing Starlette/httpx deprecation warning, 57.74 seconds |
| Full Java native Mongo | Included in final Operations:88 tests, no failures/errors, 1 existing Redis-dependent skip (87 passed) |
| New AI usage tests | 16 native Mongo/ASGI cases plus1 standalone contract check, included in Chat totals |
| Python style | Ruff check/format on six new Python files:passed |
| Secret/diff/scope | Changed-file high-confidence private-key/GitHub/AWS token pattern scan:0 findings; `git diff --check`:passed; frontend diff empty |

Full Node regression ran before the final quota-default-only correction. The
corrected read adapter was then verified with a focused real Auth/Tenant case,
final build/typecheck and the entire Operations integration, including legacy
reporting actions. No unchanged Node suites were weakened or bypassed.

Final Operations starts disposable Mongo7.0.24 replica-set databases and real
Auth/Tenant HTTP servers, then runs the full Python and Java Mongo suites. Existing
external reporting/model/object storage boundaries remain explicit fixtures.
New Python tests fake only Tenant authority while exercising real Mongo queries,
grouping, transaction and HTTP controller/error behavior. The two existing Python
skips need MONGODB_AUTH_TEST_URI for principal-isolation tests; Java's skipped
Redis check needs its own fixture. No live database or credential was used.

Coverage: tenant/course isolation, exact model filter, all groupings and page
totals, UTC offset/boundary dates, no private/user/content output, malformed token
quality, numeric overflow, missing configuration/authority fields, distinct
session/service-credential failures, disabled flag, duplicate/unknown/invalid
queries, late membership revocation, changed scope, timeout/storage error
sanitization, current dual-ledger quota, no lecturer global quota, and unchanged
legacy feedback reporting envelope.

The initial Operations run reproduced a new legacy-default defect (503 vs200)
because a lean Tenant read skipped quota defaults. The raw legacy fixture was
preserved. Hydrated defaults matching existing QuotaService fixed it; the final
same full suite above passed. Earlier native Python run before the final3 edge
cases had571 passed/2 skipped; the final574 count includes those cases.

Commands use the existing local Python venv/JDK21/Maven and an ignored harness
under `.test-data/`. Logs are preserved there. No dependencies were added and no
real-data migration, deployment, GitHub push, PR or main merge was performed.
Actual production Gateway/Chat/Tenant acceptance, index/grant configuration and
representative data-size testing remain rollout conditions.
