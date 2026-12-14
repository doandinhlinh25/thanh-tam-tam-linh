# Dashboard/document R1 Test — 2026-12-12

## Outcome

**PASS for the R1 repair and executed local frontend checks. Overall feature
verification remains PARTIAL** because the real gateway/session/tenant isolation
journey is unavailable in this environment. There are no failures in this run.

R1's table/list, pagination, empty-state, placeholder and four status badge
measurements pass at 390/768/1440px, retaining the 4.5:1 threshold. All **102/102**
contrast samples pass. This run also verifies a newly built FE image containing
the final CSS, rather than reusing the earlier pre-repair image.

Next: **`$review`**. This Test stage does not replace the earlier Review decision
with an approval and does not activate a deployment.

## Scope and environment

- Worktree: `the feature worktree`.
- Branch: `feat/frontend-dashboard-documents`; base/HEAD:
  `a5002d234f6655d39a2832fe1c40eac4e713825f`. Tested the actual preserved
  uncommitted feature plus [R1 Cook](2026-12-12-frontend-dashboard-documents-r1-cook.md).
- Read status, unstaged/staged/base diffs, untracked source/test files, feature
  acceptance criteria, Review and Cook handoff. Base-to-HEAD and staged diffs
  are empty; the implementation is in the tracked working diff and untracked
  files. No test, implementation or configuration was edited during this Test.
- Opened Test, frontend testing and UI engineering skills. Commands were
  discovered from `apps/web/package.json`, Playwright configs and existing Node
  integration tests. Root Node workspace checks are not frontend evidence.
- Linux; Node **24.14.0**, npm **11.9.0**, Playwright **1.64.1**, Chromium revision
  **1248** / **156.0.8078.4**, Docker Engine **29.8.1**.
- No live target/email/password inputs are configured; checked presence only.
  Public tenant/course contract/routes are still absent from the tested base.
  Fixtures match the previously verified local selector dependency and the
  checked-in Document/dashboard contracts/handlers. This is not a new assertion
  about current remote PR or deployment state.
- Entry manifest: ignored
  `.test-data/frontend-dashboard-documents/r1-test/input-manifest.json`;
  **1,156 files**, fingerprint
  `e1da397b839dc012a97476648f152cbd9565d763c5f25ae00d39a63c46434aa4`.
  Rehash before reporting matched every input file.

## Commands and actual results

Commands ran from `apps/web` except Docker build and Git checks, which ran from
the worktree root. Python wrappers saved exact stdout/stderr and runner JSON
under the ignored `r1-test/` evidence directory.

| Command | Exit / observed result |
| --- | --- |
| `npm run typecheck` | **0 / PASS** |
| `npm run build` | **0 / PASS**, 114 modules; CSS 95.08 kB / JS 452.84 kB |
| `npm test -- --run` | **0 / PASS**, **252/252** in 16 files |
| `npm run test:e2e -- --config playwright.workspace.config.ts --workers=1 --output ../../.test-data/frontend-dashboard-documents/r1-test/workspace --reporter=json` | **0 / PASS**, **22/22**, zero skipped/flaky/unexpected; no runner errors |
| `npm run test:e2e -- --workers=1 --output ../../.test-data/frontend-dashboard-documents/r1-test/demo --reporter=json` | **0 / PASS**, **7/7**, zero skipped/flaky/unexpected |
| `npm run test:e2e -- --config playwright.auth.config.ts --workers=1 --output ../../.test-data/frontend-dashboard-documents/r1-test/auth --reporter=json` | **0 / PASS**, **14/14**, zero skipped/flaky/unexpected |
| `docker build --build-arg VITE_REAL_AUTH_ENABLED=true --build-arg VITE_DOCUMENT_READS_ENABLED=true --build-arg VITE_PUBLIC_API_BASE_URL= -t minhtam-web:slice3-r1-test-20261212 apps/web` | **0 / PASS**, final source built in Node22/Nginx image with both opt-in flags enabled for testing |
| `FE_GATEWAY_IMAGE=minhtam-web:slice3-r1-test-20261212 node --test test/gateway-deployment.test.mjs test/live-auth-artifacts.test.mjs` | **0 / PASS**, **10/10**, zero skipped; Vite/Nginx configuration, proxy/TLS and synthetic failure-artifact checks |
| Compiled CSS SHA-256 compared with the same asset in the new image using `docker run --rm --network none --entrypoint sha256sum …` | **0 / PASS**, byte-identical `index-C1CbMz_U.css` |
| `git diff --check` and input-manifest rehash | **0 / PASS**, all inputs unchanged before reporting |

Browser total: **43/43** (workspace22 + demo7 + Auth14). These are fresh results
from this requested Test stage, not the Cook counts. The 102 contrast samples
are assertions within six of the workspace cases, not additional browser tests.

New image ID:
`sha256:97692c3dab954a2238efc963b99d9dbe743721d14830229c57a4aa2743284742`.
Compiled CSS SHA-256:
`7c7cf8b6fa9e2b0452717f6d63903857e9ed38a520d53e51bbdf61411aa22d54`.
The Docker build emitted name-based warnings for the public Auth boolean
ARG/ENV; no credential was supplied. Test containers used synthetic loopback
upstreams and were removed; filtering containers by this image returned none.
This image/proxy evidence does not prove Kong or application deployment.

## Acceptance criteria

Statuses below apply to the exercised local frontend; the real backend boundary
has a separate blocked row. Source references are paired with executed tests.

| Criterion | Status | Evidence |
| --- | --- | --- |
| AC1 — disabled/anonymous routes and demo isolation | **pass, local** | Workspace component gate tests; disabled-Auth/demo browser suite; Auth suite; no workspace calls from unauthenticated/demo route cases. |
| AC2 — public transport, DTO/header/scope checks | **pass, local** | Adapter tests assert exact encoded public paths, cookies/no-store, selected tenant header, both envelopes and malformed/mismatched payload rejection. Proxy/TLS checks 10/10. |
| AC3 — real/nullable/partial dashboard | **pass, local** | Partial dashboard component/browser journey and adapter tests for either unavailable section; null counts remain unknown and evaluation stays unavailable. |
| AC4 — list search/status/course/page/states | **pass, local** | 390/1440 journey checks literal query encoding, server filter values, page reset, course/tenant changes; adapter tests bound search/page and preserve empty/out-of-range totals; loading/error/explicit retry exercised. |
| AC5 — detail metadata, recent row and safe text | **pass, local** | Recent-document opening, null artifacts, raw/UI status, attempt/nullable stage adapter test and completed excerpt rendered inert in the browser. |
| AC6 — bounded polling and cleanup | **pass, local** | Five-second updates, completed/failed stop and list refresh, close/hidden stop, processing-429 cooldown, pending-detail abort and late-result suppression cases pass. |
| AC7 — scope/session/error distinction | **pass, local** | Tenant late-read race; SESSION_INVALID revalidation; adapter 401/403/404/429/503/504 coverage; browser outage/cooldown tests retain the session. |
| AC8 — keyboard/responsive/safe rendering/readability | **pass for exercised local scope** | Escape/Enter/focus, width bounds, inert text/no persistent browser storage; original F1 and new R1 contrast cases at all three widths pass. Screen-reader/native zoom/other engines remain unverified. |
| R1 — list/empty/status contrast and minimum type size | **pass** | 57 new samples >=5.207:1 and >=12px; all four statuses measured in list and portal detail; empty/pagination/placeholder included. No lowered threshold. |
| R2 — actual gateway, issued session, current Tenant/course rights and backend isolation | **blocked** | No agreed running target or issued-account inputs; public selector dependency absent from tested base. Fixture denials cannot establish server ACL. |

## Contrast and visual evidence

| Width | Original F1 samples / minimum | New R1 samples / minimum | All measured text sizes |
| --- | --- | --- | --- |
| 390px | 15 / **5.083:1** | 19 / **5.207:1** | >=12px |
| 768px | 15 / **5.083:1** | 19 / **5.207:1** | >=12px |
| 1440px | 15 / **5.083:1** | 19 / **5.207:1** | >=12px |

Table headings measure **5.207:1**, page metadata/pagination/empty guidance/
placeholder **5.395:1**. Pending/processing/completed/failed badges measure
**5.620 / 5.904 / 5.927 / 5.786:1**, respectively, in both list and detail.
The helper reads actual computed colors (including the placeholder pseudo-element)
against the first opaque painted ancestor and applies the same relative
luminance formula. These are targeted opaque-text checks, not a complete WCAG
audit.

Manually inspected this run's list screenshots at 390/768/1440px, narrow/wide
failed-detail screenshots and the 768px empty-search state. Text fits; on the
narrow view the wide table remains in its horizontal scroller. Automated viewport
checks and focus restoration pass for all four badges at each width.

## Failures and regression analysis

**No current failure was observed.** The original R1 and inherited placeholder
failure were already reproduced before repair during Cook; their preserved
traces remain historical evidence. This Test neither suppressed those failures
nor reran a base checkout unnecessarily. No new failure required a separate
baseline worktree, and the active worktree was never stashed or reset.

The added R1 browser cases exercise real rendered states and assert sample count
as well as contrast/type size. Missing selectors cannot silently turn them into
an empty passing measurement. Existing polling/filter/session cases and all
Auth/demo regressions remain green. Tests were not edited during this stage.

## Evidence, limits and preservation

Evidence root: `.test-data/frontend-dashboard-documents/r1-test/`. It contains
input manifest, `checks.json`, per-command stdout/stderr, three browser runner
JSON reports, `contrast.json`, proxy output, Docker build output/image ID and
`css-image-check.json`. Browser output subdirectories are `workspace/`, `demo/`
and `auth/`; screenshots use `list-contrast-<width>.png`,
`status-contrast-<width>.png`, `empty-contrast-<width>.png` in the workspace test
directories. All account/content values in these checks are synthetic.

- **Live blocked:** real HTTPS cookies/SameSite/CORS, cross-tenant denial,
  membership revocation, session reconciliation with the actual services and
  deployment are unverified. Keep the shared document-read rollout gate closed.
  Worker execution and write operations remain outside this slice.
- **Coverage limits:** screen reader, native browser zoom and non-Chromium are
  unverified. The selector browser fixture has one page; course/tenant/navigation
  pending-detail scenarios close the inert modal first and chiefly establish
  close cancellation followed by navigation. They do not prove every possible
  live authorization or in-flight processing race.
- No frontend lint/formatter scripts exist. Root Node/OPA/backend suites were
  not run as substitutes for frontend checks. No dependency update or install
  change was made.
- All **1,156 input files** matched their entry hashes before reporting. Only
  this report and the Test handoff append were intentionally written. Git status
  and the empty index were checked; no implementation/test/source fix,
  commit/push/merge/PR/deployment or Review stage occurred.

The scoped R1 repair is **PASS**; full feature verification is **PARTIAL** only
for the explicitly unverified boundaries above. Recommended next action:
**`$review`**, with R1's fresh passing evidence and R2's existing live gate.
