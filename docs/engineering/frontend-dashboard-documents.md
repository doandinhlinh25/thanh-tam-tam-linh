# Frontend slice 3 — dashboard and document reads

## Scout

User requested worktree cleanup and implementation of step 3 (dashboard and
document list/detail/filter/poll). Fetched `origin main` on 2026-12-12 and created
`feat/frontend-dashboard-documents` at `a5002d234f6655d39a2832fe1c40eac4e713825f`
in a clean sibling worktree. Original main/untracked work and all dirty or
unmerged worktrees are preserved. Removed the clean, merged Auth checkout
`thanh-tam-tam-linh-fe-auth-pr` (branch retained), and pruned three missing `/tmp`
registrations. Baseline `apps/web: npm test -- --run`: 221/221 passed.

Live source is React/Vite with TanStack Query, a credentialed gateway transport,
and a real Auth provider. Admin/teacher/student workspaces still use demo data.
Verified `dashboard.v1.yaml`, `document-operations.v1.yaml`, Kong exact read
routes, Tenant reporting handler, and DocumentOperationsController/Service.
Dashboard uses `{code,data}`; Document uses `{successful,data,error}`.
Unknown progress/counts/excerpts remain null. Processing returns poll interval
0 or 5 seconds. Document upload/public worker delivery is outside this slice.

Tenant/course selectors depend on reviewed `tenant-course.v1.yaml` and the four
public routes on `feat/public-tenant-course-gateway` at `9ca4023` (#38/#40).
These are absent from fetched main. Implement against that explicit dependency,
keep activation off by default, and do not change backend or stack unmerged
backend commits into this branch. Browser fixture tests do not prove deployment.

## BA

Authenticated members select an authorized organization and optionally a course.
Owners/admins/lecturers see the dashboard; students use document reads. Server
ACL remains authoritative. Separate real `/workspace` routes from demo routes.
Account links to the real workspace when enabled. A disabled slice sends no
workspace requests. Tenant/course selectors use paged, authorized server lists.

Acceptance criteria:

1. Disabled/anonymous routes make no workspace API requests; demo stays isolated.
2. Requests use public gateway, cookies/no-store and correct selected tenant.
   DTO decoders reject malformed data and mismatched tenant/course/document IDs.
3. Dashboard renders real counts, nullable/partial sections and recent documents;
   unavailable values are not zeros and evaluation is unavailable.
4. Document list has server literal search (100 chars), course/status filters,
   pagination, loading/empty/error/retry and resets pages after filter changes.
5. Detail shows server metadata, nullable artifacts, safe text, raw/UI status and
   actual attempt/stage. Recent dashboard rows open document details.
6. Processing honors server 5s/0s, stops at completion/failure/error, pauses while
   hidden, aborts on close/scope/navigation/session changes, and refreshes summaries
   on terminal status. It never simulates progress or starts a worker.
7. A scope change cannot show previous scope's results or accept late responses.
   401 triggers session revalidation; 403/404/429/503/504 stay distinct. A dependency
   outage never logs a user out. Retry-After delays explicit retry.
8. Keyboard/modal focus and narrow/wide layouts remain usable; no raw HTML,
   persistent credentials, upload/reprocess/delete actions or fixture fallback.

## Analyze

Use a separate real workspace and focused DTO adapters with existing transport
and QueryClient. Reusing demo LearningDocument would convert nulls to fabricated
values and mix demo operations with live data. Separate DTOs avoid that. Query
keys include account/tenant/course/filters; no previous-data placeholder, no
automatic retries, gcTime=0 for workspace reads. Scoped component lifetimes
cancel obsolete requests. Only open processing details and active pending lists
poll; dashboard refresh is explicit or caused by a terminal processing update.

## Plan

1. Add workspace DTO/API decoders and safe errors; tenant/course read dependency
   has explicit references above. Unit tests cover both envelopes, scope checks,
   nulls, errors, cancellation and query/header encoding (AC2/3/7).
2. Add gated authenticated workspace and paged selectors; wire account/routes.
   Tests cover gates, auth and scope races (AC1/7).
3. Build live dashboard, list/filter/page, detail and lifecycle polling using
   existing UI primitives and tokens (AC3–6/8).
4. Run frontend typecheck, Vitest, build and Chromium fixture journeys at 390/1440
   widths with keyboard/modal checks and stopped/hidden polling (AC1–8). Inspect
   diff; report live backend checks as blocked by dependency/deployment.
5. Document activation and operations map. Rollback: turn off
   `VITE_DOCUMENT_READS_ENABLED` and rebuild; Auth and demo remain independent.

Skills opened/applied: frontend-feature-workflow, frontend-git-flow,
frontend-api-integration, frontend-security, frontend-ui-engineering,
frontend-forms (search form), frontend-testing. User's scoped implementation
request authorizes Cook under frontend-feature-workflow. No commit/push/PR.

## Cook

Implemented a separate opt-in real `/workspace` route family, paged server tenant
and course selection, dashboard and Document-specific envelope/DTO decoders,
server search/status/course/page filters, metadata/excerpt detail, and processing
polls. All reads use existing cookie/no-store gateway transport with cancellation;
cache keys include user/tenant/course/filters and gcTime=0. No dependency changed.

Pending lists refresh every five seconds. Open details use the server 0/5-second
hint, stop on terminal/error, and invalidate list/dashboard on a terminal result.
Hidden views pause polls. Explicit retries honor Retry-After; only a decoded
SESSION_INVALID revalidates Auth. Null progress/counts/artifacts stay unknown.
Auth's existing visible-tab reconciliation clears selected scope and rechecks the
server before displaying account data again.

Added feature tests and test-only fixtures, build flag (Vite/Docker), README and
operation map. Native Modal closes synchronously before unmount so Escape/click
returns focus and cannot reopen during a background response. A scoped positioned
table scroller prevents Chromium's modal-time horizontal overflow. StatCard omits
an empty trend hint so real metrics do not imply an uncontracted trend.

No backend, contract, dependency lockfile or shared transport changes. No automatic
commit/push/merge/PR. Existing worktrees and original main's user files preserved.

## Test

Commands below ran in `apps/web` on this worktree:

| Check | Observed outcome |
| --- | --- |
| `npm test -- --run` | **247/247 PASS**, 16 files (baseline 221) |
| `npm run build` | **PASS**, includes TypeScript build; Vite production bundle |
| `npx playwright test --config playwright.workspace.config.ts --workers=1` | **9/9 PASS**, Chromium 390/1440px, filters/pages, detail, keyboard/focus, polling/hidden/terminal/error/Retry-After, student navigation, inert excerpt and no persistent storage |
| `npx playwright test --workers=1` | **7/7 PASS**, existing Auth-disabled/demo journeys |
| `npx playwright test --config playwright.auth.config.ts --workers=1` | **14/14 PASS**, existing Auth/signup/MFA/session and demo isolation |
| `node --test test/gateway-deployment.test.mjs test/live-auth-artifacts.test.mjs` | **6 PASS / 4 SKIP**, no failures; four Nginx Docker cases require FE_GATEWAY_IMAGE |
| `git diff --check` | **PASS** |

Screenshots manually inspected at 390/1440px; detail and list stay within viewport,
table scrolls independently, Escape restores focus, and HTML excerpt is inert.
Artifacts live in ignored `.test-data/frontend-dashboard-documents/browser/`.
No screen reader, native zoom or automated contrast scan was run.

AC1–AC7: **PASS in frontend contract fixtures**. AC8: **PASS for exercised Chromium
keyboard/modal/responsive/text/storage checks**, screen-reader and cross-browser
coverage unverified. Diff review found no production fixture imports, credential
storage, raw HTML, internal route or unrelated service changes. Root Node checks
were not used as FE evidence. No FE lint/format scripts exist.

Live integration: **BLOCKED / unverified**, because public tenant/course dependency
is absent from fetched main and no agreed running dashboard/Document environment
with an issued account was supplied. Frontend fixtures do not prove server ACL,
real cookie/SameSite behavior, ingestion worker or public gateway deployment.
Nginx image was not built; related optional cases skipped. Existing npm install
reports four high audit findings; no dependency changes or forced audit fix.

Next owner action: integrate/deploy Tenant/course PRs #38/#40, enable dashboard and
Document reads in an isolated gateway environment, then run real session/scope
smoke before enabling `VITE_DOCUMENT_READS_ENABLED` in a shared build. This slice
is implemented and locally tested; deployment remains off by default.

### Formal Test follow-up — 2026-12-12

User requested the separate `$test` stage. Overall **FAIL**: expanded suite has
252/252 Vitest, typecheck/build, 37 passing functional Chromium cases and 10/10
proxy/artifact checks, but the new metadata contrast test fails (2.72–3.40:1).
The defect exists in base shared styles and is inherited by this workspace. This
result supersedes the earlier unmeasured AC8 pass above. No production fix was
made during Test. See [formal report](../reports/2026-12-12/2026-12-12-frontend-dashboard-documents-test.md)
for AC1–AC8 mapping, baseline reproduction, new tests and live blockers. Next is
`$cook` F1, followed by Test; Review has not started.

### F1 Cook/retest — 2026-12-12

User approved the small contrast repair and immediate retest. Scoped live metadata
now uses the existing darker `--muted` color; detail size/version is 12px. The
4.5:1 threshold is preserved and exercised at 390/768/1440px. All 45 measured
samples pass, minimum 5.08:1. Typecheck/build, 252 Vitest and 40 Chromium cases pass.
F1 is closed; **local repair verification PASS**, full live verification remains
**PARTIAL** for the documented dependency/environment gates. See
[Cook](../reports/2026-12-12/2026-12-12-frontend-dashboard-documents-contrast-cook.md)
and [retest](../reports/2026-12-12/2026-12-12-frontend-dashboard-documents-contrast-retest.md).
No dependency/rollout/Git publication action. Next is `$review`.

### Review R1 Cook — 2026-12-12

Review found remaining low contrast in list/empty/pagination/status text, outside
the earlier F1 measurement selectors. User approved its repair with `$cook sửa
lỗi`. Scoped CSS now darkens those areas and live search placeholder text; small
filename/page metadata/pagination is 12px. Regression checks cover all four
statuses in list and portal detail, populated/empty lists, and the placeholder at
390/768/1440px. The new tests reproduced the failures before repair.

Final Cook verification: typecheck/build, 252 Vitest and 22 workspace + 7 demo
Chromium cases pass. All 102 measured samples pass the retained 4.5:1 threshold;
57 new samples have minimum 5.207:1, and the original 45 remain >=5.083:1.
See [R1 Cook report](../reports/2026-12-12/2026-12-12-frontend-dashboard-documents-r1-cook.md)
for tasks, the related placeholder extension, commands and evidence. This is
implementation verification; next stages are `$test` then `$review`. Real
dependency/session/ACL verification and shared rollout remain separately gated.
