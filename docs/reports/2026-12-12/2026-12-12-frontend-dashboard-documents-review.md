# Frontend dashboard/document review — 2026-12-12

## Decision

**REQUEST CHANGES.** One confirmed **Medium** defect leaves AC8 unmet: the
document list and status badges still fail normal-text contrast. The earlier F1
fix works for its measured dashboard/detail metadata, but its regression test
does not cover these other visible elements. No Critical or High defect was
identified in the reviewed change.

Return to **`$cook` for R1**, then Test and Review. Real deployment verification
remains a separate condition; keep the documented rollout gate closed.

## Scope and method

- Worktree: `the feature worktree`.
- Branch: `feat/frontend-dashboard-documents`; base and HEAD both
  `a5002d234f6655d39a2832fe1c40eac4e713825f`.
- Read `git diff <base>...HEAD` (empty), the actual uncommitted tracked diff
  (10 files), and the untracked implementation, fixtures, tests and workflow
  records. The index was empty. Reviewed the full feature, including the contrast
  repair, against [BA AC1–AC8 and Plan](../../engineering/frontend-dashboard-documents.md).
- Opened Review and the frontend workflow, API integration, architecture,
  security, testing and UI engineering skills. Checked the live source rather
  than treating the historical empty-frontend discovery as current.
- Compared adapters with dashboard/document OpenAPI, Node/Java handlers and Kong
  configuration at the base. Read the selector dependency via local
  `9ca4023fa3835cfc068fdb26ff5d948f6ed48777`; it is absent from this feature base.
  No assertion about current remote PR or deployment state is made.
- This review used fresh source reads and an additional browser probe in the
  authoring session. It was not performed by a separate reviewer agent.
- No backend, contract, dependency, lockfile, transport or unrelated feature
  changes were found. Shared `Modal` focus restoration and optional `StatCard`
  hints have direct workspace uses and fit the planned interaction/metric work.

## Findings

### R1 — Confirmed defect — Medium — remaining normal-text contrast failures

**Location:** `apps/web/src/shared/theme/styles.css:1300`;
`apps/web/src/features/documents/pages/LiveDocumentsPage.tsx:33`, `:35`, `:38`;
`apps/web/e2e/workspace.fixture.spec.ts:243`.

**Finding:** the new scoped contrast override reaches descriptions, stat labels,
muted-copy and detail size/version. The document list still inherits light table
headers, page-count metadata, pagination, empty-state copy and badge foregrounds
from shared styles (`styles.css:122`, `:132`, `:208`, `:218`, `:224`, `:472`).
The contrast test visits dashboard/detail and omits these selectors and states.

**Impact:** users with low vision can struggle to identify columns, read result
counts and page metadata, understand an empty search, or read processing status.
These are functional text labels. At 12px, bold badge/header text still requires
4.5:1; the 3:1 large-text exception does not apply. The page-count and pagination
lines also remain only 7–8px, a separate readability concern.

**Evidence:** an in-memory Chromium probe served the actual Vite workspace with
both opt-in flags enabled and intercepted synthetic contract responses. It reused
the checked-in computed-color/luminance helper. The probe exercised populated and
empty document lists at 390/768/1440px and all four UI statuses. Its assertion
exited **1** because the measured ratios were below 4.5:1. No source or test file
was modified to run the probe.

| Visible element | Foreground / painted background | Font size | Measured ratio |
| --- | --- | --- | --- |
| Five named table headers | `#989eae` / `#fafbfc` | 12px | **2.586:1** |
| “Chưa có số trang” | `#999eae` / white | 8px | **2.673:1** |
| Result count / pagination | `#9298a8` / white | 7px at 390; 8px at 768/1440 | **2.885:1** |
| Empty-search guidance | `#8c92a3` / white | 12px | **3.109:1** |
| Pending badge | `#68738c` / `#edf0f5` | 12px | **4.160:1** |
| Processing badge | `#a86a1b` / `#fff4df` | 12px | **4.061:1** |
| Completed badge | `#278765` / `#eaf7f1` | 12px | **4.024:1** |
| Failed badge | `#c2535d` / `#fff0f1` | 12px | **4.049:1** |

Ratios were identical at all three widths. The probe excludes the last table
header, whose label is intentionally screen-reader-only. These colors predate
the feature; the new surface inherits them. The scoped F1 repair remains valid
for its original samples. Passing that narrower check does not verify AC8 for
the whole workspace.

**Recommendation:** add scoped readable foregrounds for the remaining live table,
pagination, empty-state and four badge variants, including badges in the portal
detail. Bring the 7–8px list metadata/pagination up to the established readable
size. Extend the contrast regression to populated/empty lists and all statuses
at the same three widths, retaining 4.5:1. Recheck layout/focus and the affected
frontend suites.

Reproduction from `apps/web`, with the Vite command in one terminal:

```sh
VITE_REAL_AUTH_ENABLED=true VITE_DOCUMENT_READS_ENABLED=true VITE_PUBLIC_API_BASE_URL= DEV_GATEWAY_UPSTREAM= DEV_TLS_CERT_FILE= DEV_TLS_KEY_FILE= npm run dev -- --host 127.0.0.1 --port 4182 --strictPort
```

Run this in a second terminal. It prints the failing text/ratio/size and exits 1
on the reviewed source. All accounts, identifiers and response data are fixtures.

```sh
node --input-type=module <<'JS'
import { chromium } from '@playwright/test';
import { measureNormalTextContrast } from './e2e/helpers/textContrast.ts';
import { account } from './src/test/authFixtures.ts';
import { tenantId, tenantPage, coursePage, document, shared, pageOf } from './src/test/workspaceFixtures.ts';
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  let empty = false;
  const statuses = ['pending', 'processing', 'completed', 'failed'];
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const body = path.endsWith('/auth/me') ? { code: 'success', account }
      : path.endsWith('/auth/csrf') ? { code: 'success', csrfToken: 'synthetic-csrf' }
      : path === '/api/v1/tenants' ? shared(tenantPage())
      : path.endsWith('/courses') ? shared(coursePage())
      : shared(pageOf(empty ? [] : statuses.map((uiStatus, i) => ({ ...document, id: document.id + '-' + i, uiStatus }))));
    await route.fulfill({ json: body });
  });
  for (const width of [390, 768, 1440]) {
    empty = false;
    await page.setViewportSize({ width, height: 950 });
    await page.goto('http://127.0.0.1:4182/workspace/documents');
    await page.getByLabel('Tổ chức', { exact: true }).selectOption(tenantId);
    await page.getByRole('table').waitFor();
    const populated = await measureNormalTextContrast(page, [
      '.live-workspace th:not(:last-child)', '.live-workspace .document-name-cell span',
      '.live-workspace .pagination > span', '.live-workspace .status-badge',
    ]);
    empty = true;
    await page.getByRole('searchbox').fill('no results');
    await page.getByRole('searchbox').press('Enter');
    await page.getByText('Không tìm thấy tài liệu', { exact: true }).waitFor();
    const blanks = await measureNormalTextContrast(page, ['.live-workspace .empty-state p']);
    const failures = [...populated, ...blanks].filter(sample => sample.ratio < 4.5);
    console.log(JSON.stringify({ width, failures }, null, 2));
    if (failures.length) process.exitCode = 1;
  }
} finally { await browser.close(); }
JS
```

### R2 — Concern — Medium — live authorization/publication still unverified

**Location:** `apps/web/README.md:72`;
`apps/web/src/features/workspace/api/workspaceApi.ts:94`;
`infrastructure/gateway/kong/kong.yml` at the tested base.

**Finding:** selector contract/routes are an explicit dependency outside this
base, and workspace tests intercept API calls. No running target/issued-account
evidence verifies the complete real browser → gateway → Auth/Tenant/Document
journey. This is a known, mitigated integration gate, not a demonstrated server
authorization defect.

**Impact:** enabling a shared bundle prematurely could make selectors unavailable
and would rely on unverified cookie/CORS/authorization behavior. Mocked denial
responses cannot establish server tenant isolation.

**Evidence:** `tenant-course.v1.yaml` is absent in the reviewed checkout; the
required metadata operations exist on the separately reviewed local dependency.
`workspace.fixture.spec.ts:18` intercepts every `/api/v1/**` request. The feature
defaults off in both `.env.example` and Docker; README records activation gates.

**Recommendation:** retain that mitigation. Integrate/deploy the dependency and
run an issued-account smoke through the intended HTTPS gateway: tenant/course
selection, dashboard, list/filter/detail/poll, cross-tenant denial, membership
revocation/session expiry and dependency errors. Rebuild/verify the final image
when preparing release. No deployment action is requested by this Review.

## Acceptance coverage

Statuses distinguish frontend behavior from the real backend boundary.

| AC | Status | Code and evidence |
| --- | --- | --- |
| AC1 — disabled/anonymous isolation | **PASS, local** | Workspace gate precedes selectors; authenticated component lifetime; real/demo route separation. Component tests assert no workspace reads. |
| AC2 — public transport, DTO and scope | **PASS, local; live BLOCKED (R2)** | Existing credentialed origin-checked transport, no-store, document tenant header, per-envelope decoders, tenant/course/reference validation; adapter assertions. |
| AC3 — honest dashboard | **PASS, local** | Null/unavailable values remain unknown, status totals are checked, evaluation unavailable; both partial-section directions covered by adapters. |
| AC4 — server list/filter/pagination/states | **PASS behavior, local** | Literal encoded query, max 100, submitted search, course/status page reset, error/empty/retry and server pagination; component/browser assertions. Readability is R1 under AC8. |
| AC5 — detail and recent-document opening | **PASS, local** | Reference/scope checks; nullable metadata, raw/UI state and attempt/stage; React text rendering for excerpts and safe public failure projections; browser inert-script check. |
| AC6 — polling, cleanup, refresh | **PASS, local** | Server 0/5 interval, terminal/error stop, visibility guard, scoped query signal and unmount, terminal invalidation. Re-ran completion, failure and processing-429 browser cases. |
| AC7 — isolation and error distinction | **PASS, local; live BLOCKED (R2)** | Keys/lifetimes isolate user/tenant/course/filter, gcTime=0, cancelled responses ignored; only SESSION_INVALID revalidates. 403/404/429/503/504 remain distinct. Real server revocation/ACL not proved. |
| AC8 — accessible, safe, usable UI | **FAIL (R1)** | Exercised keyboard/focus/width/text/storage behavior is retained; original contrast samples pass. Broader list/status probe fails. Screen-reader/native zoom/non-Chromium remain unverified. |

## Test evidence assessment

Checks independently executed during this Review, from `apps/web` unless noted:

| Check | Observed result |
| --- | --- |
| `npm test -- --run src/features/workspace` | **PASS**, 31/31 in two files |
| `npm run test:e2e -- --config playwright.workspace.config.ts --workers=1 --grep 'contrast\|processing polls\|processing failure\|processing 429'` | **PASS**, 6/6 Chromium cases; three viewport F1 checks plus completion, failure and 429 |
| In-memory populated/empty list contrast assertion above | **FAIL**, exit 1, 15 failing normal-text samples per width with four synthetic rows; R1 |
| `git diff --check` (worktree root) | **PASS** |
| All tracked/untracked non-ignored file fingerprint before report writes | **UNCHANGED**, 1,154 files; fingerprint below |

The quoted grep uses the literal alternation expression
`contrast|processing polls|processing failure|processing 429` in the shell.
The ad hoc assertion is not part of the checked-in suite; no regression test was
added during this read-only stage. Its failing selectors/results and runnable
reproduction are recorded here. The temporary Vite server and probe browsers
were closed after inspection.

The [retest report](2026-12-12-frontend-dashboard-documents-contrast-retest.md)
records 252/252 Vitest, typecheck/build and 40/40 browser passes. Its preserved
`contrast-fix/workspace-results.json` has 19 expected, zero unexpected/skipped/
flaky and no runner errors. Its 45 contrast measurements and CSS/E2E digests
match the reviewed input. Those are prior-stage results, not additional full
runs during Review. Historical proxy checks tested an image built before the
contrast repair and do not establish final-image or live Kong readiness.

The tests exercise observable request paths, headers, rendered content, aborts,
cooldowns and terminal behavior and would detect relevant regressions. Their
contrast coverage is narrower than AC8, which explains R1 despite green suites.
Other coverage limits: selector pagination is implemented but the supplied
selector browser fixture has one page; the course/tenant/navigation pending-
detail scenarios close the inert modal first, so they chiefly prove close
cancellation followed by navigation. They do not independently prove every
possible in-flight processing/navigation race. No additional defect is asserted
from those coverage limits.

## Remaining risks and preservation

- R2's live gate is unchanged; mocked UI tests cannot certify server ACL or
  real cookie/SameSite/CORS behavior. Worker execution and write operations are
  outside this slice.
- Screen-reader, native zoom, other browser engines and exhaustive accessibility
  coverage remain unverified. The measured R1 failures alone are sufficient to
  withhold acceptance.
- No implementation, tests, feature record or prior report was edited. The only
  intentional document writes are this report and the Review handoff append.
  `git status` preserves the original 30 modified/untracked paths and adds this
  report; index remains empty. No commit/push/merge/PR/deployment occurred.
- Before report writes, all 1,154 tracked/untracked non-ignored regular files
  matched the entry fingerprint:
  `9cc167321d6aa4ff9a2c8366345ab27d4ecf29e44b78b1522c9e59fed213a0b3`.
  Final normalized verification excludes this new report and substitutes the
  original handoff hash; the same fingerprint confirms no other file changed.

## Next action

**`$cook` R1 → Test → Review.** Acceptance requires readable live list/status
text and regression coverage for the omitted states. Keep live activation gated
until R2's independently documented deployment checks are available.
