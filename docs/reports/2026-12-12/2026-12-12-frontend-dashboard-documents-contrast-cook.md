# Dashboard/document contrast Cook — 2026-12-12

## Authorization and preflight

User: “`$cook sửa tương phản lại rồi test lại`”. This directly approves the small,
fully specified F1 remediation from the [Test report](2026-12-12-frontend-dashboard-documents-test.md),
and the subsequent Test rerun. Under Cook's small-change rule the request is the
plan; no new architecture or deployment decision is needed.

Continued in existing `feat/frontend-dashboard-documents` worktree at
`a5002d234f6655d39a2832fe1c40eac4e713825f`, matching the feature record baseline.
Read branch/status/worktrees/log, tracked/cached diff and affected untracked files.
Index was empty. Did not switch branch, reset/stash, commit or change other
worktrees. Read Cook, Test, frontend UI/testing and Git flow skills.

The existing contrast test was run **before editing** and failed at 2.72–3.40:1,
reproducing F1. The prior Test stage already proved the shared base colors had
the same problem; another baseline checkout was unnecessary.

## Tasks and changes

| Approved task | Files | Change / purpose | Outcome |
| --- | --- | --- | --- |
| T1 — fix F1 colors and review detail readability | `apps/web/src/shared/theme/styles.css` | Three added lines scope description/stat-label/muted-copy colors to the real workspace/detail, reuse existing `--muted` (`#626a80`), and increase detail size/version from 8px to 12px | DONE |
| T2 — retain and exercise the regression | `apps/web/e2e/workspace.fixture.spec.ts` | Keep the 4.5:1 threshold; run the same metadata checks at 390, 768 and 1440px, assert size/version >=12px and viewport bounds, save synthetic screenshots | DONE |
| T3 — rerun checks and handoff | This report, retest report, feature record and handoff | Record observed checks and preserve the separate live-integration limitations | DONE |

The real detail is rendered through a portal, so it receives an explicit
`.live-detail` selector; the parent `.live-workspace` selector cannot reach it.
Other pages' shared colors are unchanged. Existing pre-feature stylesheet and all
previous feature changes remain intact. No JS behavior, auth, contract, dependency,
lockfile, rollout flag or gateway setting changed.

## Verification and deviations

- Before fix: targeted contrast command **exit 1 / FAIL**, as expected from F1.
- After T1/T2: targeted contrast checks **3/3 PASS**, exit 0.
- Final full local rerun: TypeScript/build **PASS**; Vitest **252/252 PASS**;
  workspace **19/19**, demo **7/7**, Auth **14/14** Chromium tests **PASS**.
- Measured 45 metadata samples: minimum **5.083:1**, maximum **5.951:1**. The new
  12px size/version text measures **5.395:1**. Screenshot inspection at all three
  widths found no horizontal overflow or modal clipping from the size increase.
- `git diff --check` passed. Pre-edit manifest rehash proved only the intended CSS
  and E2E file changed before reporting. Tests were strengthened, not relaxed.
- No scope deviations or tasks outstanding. The small font adjustment was already
  part of F1's recommended readability check and the user-approved repair.

Full commands, acceptance mapping and evidence are in the
[retest report](2026-12-12-frontend-dashboard-documents-contrast-retest.md).
Backend live validation, screen reader and non-Chromium coverage remain separate
limitations. No commit, push, merge, PR, deployment or Review stage was performed.
