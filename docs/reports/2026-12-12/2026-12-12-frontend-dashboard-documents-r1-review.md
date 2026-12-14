# Dashboard/document R1 Review — 2026-12-12

## Decision

**APPROVE WITH CONDITIONS.** R1 is **closed**: its scoped contrast/type-size fix
and regression coverage satisfy the requested repair. No unresolved confirmed
implementation defect or Critical/High finding was identified in this review.

The remaining condition is **R2, Medium Concern**: retain the disabled shared
rollout until the public dependency and real gateway/session/scope journey are
verified. This approves the prepared frontend subject to that existing activation
gate; it is not a production/security certification or deployment authorization.
It supersedes the earlier R1-based `REQUEST CHANGES` for the reviewed revision;
the earlier report remains preserved as history.

## Scope and method

- Worktree: `the feature worktree`.
- Branch: `feat/frontend-dashboard-documents`; recorded base and HEAD:
  `a5002d234f6655d39a2832fe1c40eac4e713825f`.
- Read the actual base-to-HEAD diff (empty), tracked working diff (10 files),
  staged diff (empty) and untracked feature/test files. The implementation is
  uncommitted. Reviewed against [AC1–AC8 and Plan](../../engineering/frontend-dashboard-documents.md),
  [prior Review](2026-12-12-frontend-dashboard-documents-review.md),
  [R1 Cook](2026-12-12-frontend-dashboard-documents-r1-cook.md) and
  [R1 Test](2026-12-12-frontend-dashboard-documents-r1-test.md).
- Opened Review and the relevant frontend API integration, security,
  architecture, UI and testing skills. Read contracts, working handlers,
  transport/session lifetimes and gateway configuration where the frontend
  relies on them. The selector contract was checked at the recorded local
  dependency `9ca4023`; current remote/deployment state was not inferred.
- Re-read source and assessed the test assertions independently of their report
  conclusions. This is the authoring session, not a separate reviewer agent.
  Re-ran the critical workspace and rendered-contrast checks below.
- No application, backend, dependency, migration or configuration changes were
  made during Review. Only this report and the Review handoff append are written.

## Findings, sorted by severity

### R2 — Concern — Medium — actual public dependency/session/ACL remains unverified

**Location:** `apps/web/README.md:70`;
`apps/web/src/features/workspace/api/workspaceApi.ts:94`;
`apps/web/e2e/workspace.fixture.spec.ts:18`.

**Finding:** tenant/course public reads are an explicit dependency absent from
this feature base. Browser workspace tests intercept their API calls, and no
live target/issued-account inputs are configured. The fresh Nginx/proxy checks
use synthetic upstreams. They do not prove the complete gateway/Auth/Tenant/
Document deployment or current server permissions.

**Impact:** enabling a shared frontend prematurely could leave scope selection
unavailable and rely on unverified cookie/CORS/session/tenant behavior. No server
authorization vulnerability was demonstrated; the risk is a known verification
gap with an existing mitigation.

**Evidence:** `contracts/openapi/tenant-course.v1.yaml` is absent in this checkout;
its recorded DTOs/public operations exist on local `9ca4023`. `.env.example` and
Docker default the frontend read flag off. README explicitly requires the public
dependency, HTTPS/session topology and backend feature configuration. Tests use
contract-shaped intercepts and the current Test report labels real ACL/session
verification blocked.

**Recommendation / approval condition:** keep
`VITE_DOCUMENT_READS_ENABLED=false` for shared rollout until the dependency is
integrated/published in the intended environment and an issued-account smoke
verifies tenant/course selection, dashboard, list/filter/detail/poll, actual
session expiry and tenant/course denial/revocation through the HTTPS gateway.
Verify the real cookie/CORS boundary in that topology. Tenant, Auth, Document and
Platform owners supply this integration evidence. No additional frontend code
fix is required for R2 on the evidence reviewed here.

## R1 closure

`styles.css:1300` extends the live muted-color scope to table headings, page-count
metadata, pagination and empty guidance. The following rules give filename/page
metadata/pagination 12px, darken the live placeholder and all four status badge
foregrounds. `.live-detail` explicitly covers the portal. The changes leave the
shared demo styling outside these scopes, retain status labels/backgrounds and
do not modify API/session behavior.

`workspace.fixture.spec.ts:255` exercises populated and empty lists, the search
placeholder, and all four statuses in both list and detail at 390/768/1440px.
It checks 19 measured samples per width, 4.5:1, minimum 12px, viewport bounds and
Escape/focus restoration. The helper reads the placeholder's computed style;
its production opacity is explicitly 1. The original F1 assertions remain.
This is a small, relevant extension to the approved readability repair.

| R1 area | Verified contrast | Type size |
| --- | --- | --- |
| Table headings | **5.207:1** | 12px |
| Page metadata / pagination / empty guidance / placeholder | **5.395:1** | 12px |
| Pending badge, list and detail | **5.620:1** | 12px |
| Processing badge, list and detail | **5.904:1** | 12px |
| Completed badge, list and detail | **5.927:1** | 12px |
| Failed badge, list and detail | **5.786:1** | 12px |

The retained original metadata has minimum **5.083:1**. The Test artifacts contain
102 passing measurements in total (45 original + 57 new). The Cook stage's
preserved failing-before traces establish that the new checks detect the old
colors, including the placeholder; the threshold was not relaxed. Fresh Review
reruns pass all six contrast cases. Inspected the Review run's 390px list and
1440px failed-detail screenshots; larger text and the badge fit the existing
scroller/modal layouts.

## Acceptance coverage and source assessment

| AC | Review status | Source/evidence |
| --- | --- | --- |
| AC1 — disabled/anonymous and demo isolation | **PASS, local** | `WorkspacePage` gates reads before rendering authenticated scope; `/workspace/*` uses the Auth provider and separate demo routes. Gate/isolation assertions pass. |
| AC2 — gateway, cookies/no-store, DTO and scope | **PASS, local; live conditional (R2)** | Central transport fixes credentials/origin/redirect behavior; per-operation decoders check response shape and tenant/course/document identity; matching Document tenant header. Contracts and handlers support the consumed projection. |
| AC3 — honest dashboard | **PASS, local** | Nullable/partial sections remain unknown, counts/status totals checked, recent references scoped, evaluation unavailable; `LiveOverviewPage` renders those distinctions. |
| AC4 — list/filter/page/loading/empty/error/retry | **PASS, local** | `LiveDocumentsPage` submits bounded encoded search, resets pagination on filter/course changes, uses server page flags and avoids previous-data placeholders. Query/empty/error/browser assertions match behavior. |
| AC5 — metadata/detail/recent/safe text | **PASS, local** | Recent row opens a validated reference; metadata and attempt/stage preserve nulls; document/excerpt/failure strings render as React text. No raw HTML or fixture fallback in production paths. |
| AC6 — polling and cleanup | **PASS for exercised local paths** | Pending list interval is bounded; detail uses server 0/5, status/error/visibility guards, consumed cancellation signals and keyed lifetimes. Terminal state invalidates list/dashboard. Prior full browser tests cover stop/refresh/abort behavior. |
| AC7 — scope/session/errors | **PASS, local; live conditional (R2)** | User/tenant/course/filter query keys, gcTime=0 and unmount cancellation isolate old results. Only decoded SESSION_INVALID revalidates Auth; 403/404/429/503/504 and explicit Retry-After remain distinct. |
| AC8 — usable, accessible, safe UI | **PASS for exercised local scope; R1 closed** | Native modal/focus and responsive bounds retained; original/new contrast checks pass; text/storage assertions remain meaningful. Screen-reader, native zoom and other engines are unverified. |

The structure follows existing feature ownership and uses the existing transport,
QueryClient and primitives. Scope selection stays local to authenticated component
lifetimes. No persisted credential, raw-HTML insertion, internal route, debug
logging or production fixture import was found in the added runtime files.
The list is bounded to 20 items and excerpts to 4,000 characters; only active
pending reads poll, with no automatic retry loop. This review does not claim a
live performance benchmark. There is no schema/migration/write-operation change.

Shared `Modal` close-before-unmount and omission of empty metric hints are
proportionate to the specified focus/unknown-data behavior. No unrelated refactor,
dependency/lockfile update or backend edit appears in the feature diff. Node-only
coding conventions do not override the established frontend module boundaries.

## Test evidence assessment

Independently executed in `apps/web` during this Review:

| Command | Actual result |
| --- | --- |
| `npm test -- --run src/features/workspace` | **PASS**, 31/31 in two files |
| `npm run test:e2e -- --config playwright.workspace.config.ts --workers=1 --grep contrast --output ../../.test-data/frontend-dashboard-documents/r1-review/contrast` | **PASS**, 6/6 rendered browser cases, original/new coverage at all three widths |
| `git diff --check` (worktree root) | **PASS** |

Inspected the preceding Test's exact commands, stdout and JSON rather than
treating its summary as proof. The recorded **252/252 unit**, **43/43 browser**
(22 workspace, 7 demo, 14 Auth) and **10/10 proxy/TLS/artifact** outcomes have
matching output, zero reported skips/failures/flaky cases and no runner errors.
All 1,155 non-handoff files from the Test input manifest still match; subsequent
document-only additions are accounted for. Those full suites were not rerun
again in Review.

The tested image ID still matches
`sha256:97692c3dab954a2238efc963b99d9dbe743721d14830229c57a4aa2743284742`.
Test's CSS/image byte-match evidence addresses the earlier stale-image limitation.
Its synthetic proxy/TLS and secret-artifact checks support their stated scope,
not live backend authorization. Review screenshots are in the ignored output
directory from the command above; Test's raw evidence is in
`.test-data/frontend-dashboard-documents/r1-test/`.

The new contrast tests would fail on a color/size regression, and their sample
count prevents silently missing selectors. Other tests assert observable
request/header/filter values, null rendering, cancellation, cooldown and terminal
behavior. Limits remain: the selector fixture has one page, and pending detail
course/tenant/navigation cases close the inert modal before the next action.
They chiefly prove close cancellation followed by navigation, rather than every
possible processing/navigation race. These are coverage limits, not additional
confirmed defects.

## Conditions, remaining risks and preservation

1. Keep the shared read rollout disabled while R2's public dependency/live
   evidence is outstanding; the current defaults/documentation already provide
   this mitigation.
2. Satisfy R2's actual gateway/session/tenant-course smoke before enabling that
   shared build. Passing fixtures and local Nginx checks alone do not satisfy it.

Screen-reader, native zoom, other browsers and an exhaustive WCAG audit remain
unverified. The acceptance above is bounded to the exercised frontend behavior.
Worker execution, upload/delete/reprocess and operational deployment are outside
this slice.

No implementation or tests changed in Review. Before report writes, all **1,157**
tracked/untracked non-ignored input files matched entry fingerprint
`fd29110443acf3336ad9dc5a56aff6b00e6184af1a178077327262d042d3f175`.
Final hash/status verification permits only this new report and the handoff
append, preserving all earlier work and an empty index. No commit/push/merge/PR,
deployment or activation was performed.

**Final decision: APPROVE WITH CONDITIONS.** R1 is resolved. The next work is the
already documented R2 integration evidence before activation; no additional
Cook task is identified for the reviewed frontend repair.
