# Dashboard/document contrast retest — 2026-12-12

## Result and tested revision

**PASS for the approved F1 contrast repair and local frontend acceptance.** F1 is
closed: all measured text meets the unchanged 4.5:1 threshold, and every executed
frontend regression passes. The full slice's real backend/deployment verification
remains **PARTIAL**, with its existing live checks blocked.

Worktree: `the feature worktree`.
Branch: `feat/frontend-dashboard-documents`, HEAD/base
`a5002d234f6655d39a2832fe1c40eac4e713825f` plus the preserved uncommitted feature
and the [F1 Cook fix](2026-12-12-frontend-dashboard-documents-contrast-cook.md).
No staged changes. Input manifest and rehash confirmed only the intended CSS and
E2E file changed before the reports/handoff were appended.

Environment remains Linux x86_64, Node 24.14.0, npm 11.9.0, Playwright 1.64.1 and
installed Chromium revision 1248. Commands were discovered from `apps/web`'s
manifest/config, and ran there. The user explicitly requested Cook followed by
Test; Review has not started.

## Executed checks

| Command | Exit / observed result |
| --- | --- |
| `npm run test:e2e -- --config playwright.workspace.config.ts --workers=1 --grep contrast` before fix | **1 / FAIL**, reproduced F1; ten of fifteen original samples below 4.5 |
| Same targeted command after fix | **0 / PASS**, **3/3** viewport cases |
| `npm run typecheck` | **0 / PASS** |
| `npm run build` | **0 / PASS**, includes TypeScript build; 114 modules, CSS 94.57 kB / JS 452.84 kB |
| `npm test -- --run` | **0 / PASS**, **252/252**, 16 files |
| `npm run test:e2e -- --config playwright.workspace.config.ts --workers=1 --reporter=json` | **0 / PASS**, **19/19**, zero skipped/flaky/unexpected; stdout/JSON saved by Python wrapper |
| `npm run test:e2e -- --workers=1` | **0 / PASS**, **7/7** demo/disabled-Auth cases |
| `npm run test:e2e -- --config playwright.auth.config.ts --workers=1` | **0 / PASS**, **14/14** Auth/MFA/signup/session cases |
| `git diff --check` | **0 / PASS** |

Final browser count: **40/40 PASS** (19 workspace + 7 demo + 14 Auth). The three
targeted checks are included in the final workspace total, not added again.
No dependency changes, lint/formatter scripts or new test framework. No new check
failed after the fix; the only failure in this turn was the deliberate pre-fix
reproduction.

## F1 measurement

The helper reads actual computed foreground/font size and the first opaque
ancestor background. It measures the same selectors used in the failing test;
normal-size text must still have contrast >=4.5:1.

| Screen width | Measured samples | Lowest contrast | Size/version text |
| --- | --- | --- | --- |
| 390px | 15 | **5.083:1** | 12px, **5.395:1** |
| 768px | 15 | **5.083:1** | 12px, **5.395:1** |
| 1440px | 15 | **5.083:1** | 12px, **5.395:1** |

Compared with F1: description 3.37 → **5.08**; stat labels 3.40 → **5.40**;
last-update/unavailable text 2.72–2.89 → **5.08–5.40**; size/version 2.85 →
**5.40**. Existing metric labels still pass at 5.95. No threshold or background
was changed to conceal the failure. Three screenshots were manually inspected;
the modal remained usable and within the viewport after the text-size increase.

## Acceptance outcomes

| Criterion from feature record | Local status / evidence |
| --- | --- |
| AC1 — rollout/auth/demo isolation | **pass** — unit/component and browser regression; no workspace fallback or rollout activation |
| AC2 — public transport/DTO/scope | **pass** — 252-test suite includes exact query/header/envelope and boundary cases |
| AC3 — partial/nullable dashboard | **pass** — workspace browser and adapter tests retain honest unknown values |
| AC4 — server search/filter/page/states | **pass** — 390/1440 browser journeys and component tests |
| AC5 — document metadata/detail/safe text | **pass** — detail/nulls/attempts and inert excerpt cases |
| AC6 — polling/cancellation | **pass** — successful/failed terminal stop, hidden/closed stop, 429 explicit retry, pending-detail abort/late-result checks |
| AC7 — scope/session/error separation | **pass** — tenant races and 401/403/404/429/503/504 cases |
| AC8 — keyboard/responsive/metadata contrast | **pass for exercised local scope** — Escape/focus/viewport/storage/text tests and 45 passing contrast samples; F1 closed |

## Evidence and limits

Ignored evidence root: `.test-data/frontend-dashboard-documents/contrast-fix/`.
It contains `input-manifest.json`, retained `pre-fix/` trace, `workspace-results.json`,
raw runner output and `contrast-after.json` with all 45 measurements. Current
screenshots are under `.test-data/frontend-dashboard-documents/browser/`, named
`contrast-390.png`, `contrast-768.png`, `contrast-1440.png` inside the corresponding
test result directories. All artifact content is synthetic.

Production digests verified after testing:

- CSS: `d4aa18a543f9b2b39f2d4ff1bcb207488883567a2c0333bf5d97aed7007a95dc`.
- Workspace E2E: `beba5588f69c87e5d72a7efeee765522c159d4d039f832ed0c6a42553535c2a4`.

This CSS repair does not affect HTTP/proxy/container entrypoint behavior; Docker,
proxy/artifact checks were not rerun. Their earlier 10/10 result remains historical
evidence in the [original Test report](2026-12-12-frontend-dashboard-documents-test.md),
not a claim about a newly built image. No source changes justify another image
build for the specific contrast regression.

Real gateway/ACL/session-cookie/SameSite/worker checks remain blocked by the
previously documented environment and Tenant/course dependency. No live target or
issued-account inputs were supplied, and the feature remains disabled for shared
rollout. Screen-reader/native zoom/non-Chromium checks and a complete WCAG audit
remain unverified. This focused contrast pass does not certify the entire app.

Next: **`$review`** for this feature/fix, then live verification once dependencies
and an isolated environment are available. No further Cook task is outstanding.
