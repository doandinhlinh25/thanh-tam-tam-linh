# Frontend dashboard/document Test — 2026-12-12

## Outcome

**FAIL.** All executed functional checks passed, including seven additional
polling/cancellation journeys and all four previously skipped Nginx cases. A new
rendered-text contrast regression fails: normal-size metadata measures
**2.72–3.40:1**, below the required **4.5:1**. The same shared color rules fail on
the base commit; the new workspace inherits the problem. Live backend verification
remains blocked independently.

This is the requested `$test` stage only. No production source was changed, no
failure was suppressed, and no Cook/Review/deployment/commit/push/PR was started.

## Scope, inputs and environment

- Worktree: `the feature worktree`.
- Branch: `feat/frontend-dashboard-documents`; HEAD/base:
  `a5002d234f6655d39a2832fe1c40eac4e713825f`.
- Tested the actual uncommitted diff: ten tracked files changed plus sixteen
  untracked feature/test/documentation files at entry. Index was empty. Read
  `git status`, tracked/cached diffs, and every new source/test file; did not use
  the earlier Cook test counts as new evidence.
- Input file manifest: `.test-data/frontend-dashboard-documents/formal-test/input-manifest.json`;
  combined entry fingerprint
  `c79860a3dd0bf8f01fbbf67eeec02f9c1bc54733c8866ac42d6ab6e49d1faccb`.
  Rehash after testing confirmed the implementation/config/docs inputs were
  unchanged before this report/handoff update. Only tests/helper were added or
  extended during Test.
- Plan/criteria: [feature record](../../engineering/frontend-dashboard-documents.md),
  BA AC1–AC8 and Plan, plus [Cook handoff](../../handoffs/2026-12-12-frontend-dashboard-documents.md).
- Read `.agents/skills/test/SKILL.md` and `frontend-testing/SKILL.md`. Discovery's
  empty-FE baseline is historical: the live FE has its own manifest and commands.
- Linux x86_64, Node **24.14.0**, npm **11.9.0**, Playwright **1.64.1**, installed
  Chromium revision **1248**, Docker Engine **29.8.1**. Docker had no running
  application containers at entry. No issued-account/live target variables were
  configured; their values were never printed or inferred.
- Checked Document/dashboard contracts and working Java/Node handlers at the
  tested base. The selector contract was inspected on local reviewed
  `feat/public-tenant-course-gateway@9ca4023`. `tenant-course.v1.yaml` and its four
  public handlers/routes are absent from the tested main baseline. This test does
  not assert that remote PR state or a deployment has changed.

## Executed commands and evidence

Unless noted, commands ran from this worktree's `apps/web/`.

| Command | Exit / result | Evidence |
| --- | --- | --- |
| `npm run typecheck` | **0 / PASS** | Actual FE TypeScript project |
| `npm run build` | **0 / PASS** | 114 modules; JS 452.84 kB (129.69 kB gzip), CSS 94.39 kB; includes TypeScript build |
| `npm test -- --run` | **0 / PASS** | Final run **252/252**, 16 files; 247 passed before this stage's added tests |
| `npm run test:e2e -- --workers=1` | **0 / PASS** | Existing disabled-Auth/demo **7/7** Chromium cases |
| `npm run test:e2e -- --config playwright.auth.config.ts --workers=1` | **0 / PASS** | Existing Auth/signup/MFA/session **14/14** Chromium cases |
| `npm run test:e2e -- --config playwright.workspace.config.ts --workers=1` | **1 / FAIL** | Final run **16 PASS / 1 FAIL**; failure is the contrast check below |
| `docker build --build-arg VITE_REAL_AUTH_ENABLED=true --build-arg VITE_DOCUMENT_READS_ENABLED=true --build-arg VITE_PUBLIC_API_BASE_URL= -t minhtam-web:slice3-test-20261212 apps/web` (worktree root) | **0 / PASS** | Actual Node22/Nginx build; both feature flags compiled on, optional API origin empty |
| `FE_GATEWAY_IMAGE=minhtam-web:slice3-test-20261212 node --test test/gateway-deployment.test.mjs test/live-auth-artifacts.test.mjs` | **0 / PASS** | **10/10**, zero skipped: Vite HTTP/HTTPS/TLS/config, Nginx startup/proxy/verified CA/rejected CA, synthetic failure artifact checks |
| `git diff --check` (worktree root) | **0 / PASS** | Whitespace check; cached diff empty |
| `npm ci --no-audit --no-fund` (temporary base FE) | **0 / PASS** | Installed base's exact lockfile for independent baseline reproduction |
| `npm run test:e2e -- --config playwright.contrast-base.config.ts --workers=1` (temporary base FE) | **1 / FAIL, pre-existing** | Same rendered contrast helper fails for shared metadata rules at base; six measured samples all below 4.5 |

Final browser totals across the three configs: **37 PASS / 1 FAIL**. All functional
browser cases passed; this is not an overall pass because accessibility is an
acceptance requirement. Earlier targeted runs were diagnostic and are not counted
again. Baseline's first diagnostic attempt timed out because its probe used an
exact accessible name that omitted the existing nav badge; the baseline probe
selector was corrected without changing source or its contrast assertion. Its
final failure is the measured contrast failure, not the locator issue.

Docker image tested:
`sha256:339dbd6816350ab1f7d986ca267647609198f4fcbdabf9c5d0ab97506ee988e8`.
The only Docker build notices were name-based secret heuristics for the existing
public Auth boolean; no secret was supplied. Disposable test containers cleaned
up; `docker ps -a --filter ancestor=minhtam-web:slice3-test-20261212` was empty.

## Acceptance mapping

Statuses here refer to the isolated frontend contract fixture, with the live
server boundary reported separately below.

| ID | Status | Observed evidence |
| --- | --- | --- |
| AC1 — rollout/auth/demo isolation | **pass** | Disabled and anonymous component tests make no workspace reads; demo isolation tested; student nav has no dashboard request. Feature flag remains false by default. |
| AC2 — gateway, credentials, DTO/scope checks | **pass** | Adapter tests assert exact query/header/cookie/no-store/redirect behavior, reject malformed/mismatched metadata and unsafe selectors. Added page/search bounds, empty/out-of-range pages and 404 tests. Proxy/TLS tests pass. |
| AC3 — honest partial dashboard | **pass** | Nullable members/feedback, actual status counts/recent document, unavailable evaluation; additional adapter test covers unavailable documents with available feedback. |
| AC4 — list/filter/page/states | **pass** | Chromium at 390/1440 and component tests exercise literal search, status/course, page reset, second tenant, pending/empty/error and explicit retry. Out-of-range totals and 100-character boundary checked by adapter tests. |
| AC5 — metadata/detail/safe text | **pass** | Dashboard opens detail; null counts/excerpt stay unknown; zero chunk count retained; hostile excerpt renders inert. Added adapter test covers populated dispatch/attempt and nullable stage. |
| AC6 — bounded polling/cancellation | **pass** | Fake-clock browser tests: 5s polling, completion and failure stop, terminal list refresh, close/hidden stop; added processing-specific 429 retry gate. Pending detail tests observe browser `ERR_ABORTED`, release late responses and confirm no stale detail/poll after close/session; scope/navigation cases explicitly close the modal before using inert background controls. |
| AC7 — isolation and errors | **pass** | Tenant late-list race ignores old response; 401 SESSION_INVALID revalidates; 403/404/429/503/504 distinct; 503/504 preserve account and explicit retry; session-loss browser case returns to login and aborts pending detail. |
| AC8 — keyboard/responsive/readability/security | **fail** | Focus restoration, Escape/Enter, 390/1440 width, scroll bounds, inert HTML/no storage pass. Measured ordinary metadata text fails required 4.5:1 contrast. Screen reader/native zoom/other browsers unverified. |

## Failure F1 — metadata contrast (Medium)

Impact: low-vision users can struggle to read field descriptions, metric labels,
last-update/unavailable notices, and detail file metadata. The detail's size/version
line is also only 8px in the computed style; that is an observed readability concern
separate from the measured contrast failure.

Reproduce in the feature worktree:

```sh
cd apps/web
npm run test:e2e -- --config playwright.workspace.config.ts --workers=1 --grep contrast
```

The fixture opens `/workspace/dashboard`, selects the authorized synthetic tenant,
measures actual computed foreground and painted background, then opens the recent
document and measures detail metadata. There is no backend dependency for this
reproduction. The assertion remains `ratio >= 4.5`; no threshold was relaxed.

| Selector / visible text | Rendered color / background | Contrast |
| --- | --- | --- |
| `.page-description` | `#81879a` / `#f7f8fc`, 12px | **3.37:1** |
| `.stat-label` (four metrics) | `#858b9e` / `#fff`, 12px | **3.40:1** |
| `.muted-copy` last update | `#9298a8` / `#f7f8fc`, 12px | **2.72:1** |
| `.muted-copy` unavailable sections / excerpt | `#9298a8` / `#fff`, 12px | **2.89:1** |
| `.detail-title-row p` size/version | `#9399a9` / `#fff`, 8px | **2.85:1** |

Fifteen samples were measured; ten failed. Passing `.live-metrics dt` samples
remain in the attached evidence. This is a focused metadata contrast test, not a
complete WCAG audit.

Likely cause: these shared rules use literal muted colors rather than the darker
`--muted` token; the new scoped CSS does not override their foreground colors.
Relevant source: `apps/web/src/shared/theme/styles.css:87`, `:133`, `:145`, `:299`;
consumers are `LiveOverviewPage.tsx` and `DocumentDetails.tsx`.

Regression classification: **pre-existing shared styling, inherited by the new
surface**. Created isolated detached `the isolated temporary test base worktree` at
`a5002d2`, installed its lockfile, and used the same helper on existing demo
overview/detail. Base measured 3.34:1, 3.40:1 and 2.85:1 for the same rules.
The base stylesheet is an unchanged byte-for-byte prefix of the current stylesheet;
this feature appended scope styles. The temporary baseline source was never
modified. Only synthetic probe files were added, copied to ignored evidence,
then removed; the clean scratch worktree was removed normally.

Recommended Cook scope: use readable foreground colors for the new workspace and
detail (or deliberately fix shared metadata after regression checks), review
detail text size, then rerun the contrast test and relevant UI suites. Keep the
failing regression test and its 4.5:1 assertion.

## Tests added during this Test stage

- `workspaceApi.test.ts`: 404 normalization; populated attempt/dispatch and null
  stage; unavailable documents/available feedback; empty/out-of-range page totals;
  invalid search/page bounds. Adapter tests now **23/23**.
- `workspace.fixture.spec.ts`: failed ingestion terminal stop/refresh; processing
  429 without automatic replay; pending detail cancellation and late-result
  suppression across close/scope/navigation/session; rendered contrast regression.
- `e2e/helpers/textContrast.ts`: focused helper reads computed browser colors and
  applies relative luminance contrast to normal-size opaque text. No dependency.

No production source, manifest/lockfile, contract, service or feature flag was
changed during Test. All pre-existing tracked/untracked work preserved.

## Evidence and gaps

- Current trace/samples:
  `.test-data/frontend-dashboard-documents/browser/workspace.fixture-workspac-9035e-text-meets-WCAG-AA-contrast-chromium/trace.zip`,
  and `.test-data/frontend-dashboard-documents/formal-test/contrast-current.json`.
- Base evidence: `.test-data/frontend-dashboard-documents/formal-test/contrast-base.json`,
  `baseline-contrast/` trace and `baseline-probe/` copies. These contain synthetic
  fixture content only and are ignored by Git.
- Screenshots from the final workspace run were inspected at 390px; dashboard
  and modal fit, and faint metadata is visible. Automated viewport bounds also
  pass at 1440px. No whole-page accessibility claim is made.
- **Live session/ACL/gateway checks blocked:** no running app stack, agreed live
  target or issued-account inputs, and public Tenant/course dependency absent from
  this tested base. No real account credentials requested or guessed; no shared
  deployment/configuration modified. Real cross-tenant denial, cookie/SameSite,
  server permission revocation, operational worker and ingestion are unverified.
- Nginx proxy testing is now executed with an actual freshly built FE image and
  synthetic loopback upstreams; it does not prove Kong/backend deployment.
- No FE lint/format scripts are defined. Root Node suites/OPA/backend suites are
  not substitutes for FE checks and were not run for this source-only FE diff.
- Screen-reader, native browser zoom and non-Chromium combinations remain
  unverified. Metadata contrast coverage is targeted, not an exhaustive scan.

## Stage close

Overall **FAIL** because AC8's readability check failed, despite all functional
and proxy checks passing. Return to **`$cook`** for F1, then rerun Test. `$review`
has not started. Continue to keep `VITE_DOCUMENT_READS_ENABLED` off for shared
rollout until the independent live dependency gates are verified.
