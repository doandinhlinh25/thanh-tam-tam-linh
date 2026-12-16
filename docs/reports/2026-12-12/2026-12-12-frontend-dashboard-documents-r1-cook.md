# Dashboard/document R1 Cook — 2026-12-12

## Result and authorization

**R1 implemented; Cook verification PASS.** Live table text, pagination,
empty-state guidance and all four status badges now meet the unchanged 4.5:1
contrast requirement in the exercised Chromium views. Small list text is 12px.
The search placeholder also uses the readable muted color.

User requested “`$cook sửa lỗi`” following
[Review R1](2026-12-12-frontend-dashboard-documents-review.md). This directly
approves its small, specified repair and regression coverage under Cook's
small-change rule. The review and this request are the plan; a new substantial
design/plan stage is unnecessary. These checks are implementation verification,
not a new Review approval or a live deployment acceptance.

## Preflight and preservation

- Continued in `feat/frontend-dashboard-documents` at
  `a5002d234f6655d39a2832fe1c40eac4e713825f`, matching the feature record and Review.
  Worktree: `the feature worktree`.
- Read status/branch, all worktrees, recent log, staged/unstaged changes and the
  existing untracked tests, feature record and handoff. Index was empty.
  No branch creation/switch or remote freshness claim was needed for this repair.
- Opened Cook, frontend Git flow, UI engineering and testing skills. No active
  coordination row applies to this small repair; no parallel agents were used.
- Entry fingerprint covers 1,155 tracked/untracked non-ignored regular files:
  `47f41bb6f2d74067a7a0526d21daeab826178744cabcc50add7a1cf6e9bccacf`.
  Rehash before documentation confirmed only the three implementation/test files
  below changed. All other existing files and earlier review/test reports remain
  intact. No reset/stash, commit/push/merge/PR or deployment.

## Approved tasks and files

| Task | File | Change and purpose | Status |
| --- | --- | --- | --- |
| T1 — reproduce R1 and add regression coverage | `apps/web/e2e/workspace.fixture.spec.ts` | Add processing fixture state and three width cases. Measure five visible table headings, filename/page metadata, populated/empty pagination, empty guidance, and all four badges in both list and portal detail. Assert minimum 12px, sample count, viewport width, Escape/focus restoration and retain 4.5:1. | DONE |
| T2 — scoped contrast/readability repair | `apps/web/src/shared/theme/styles.css` | Extend existing live muted override to table/list/pagination/empty copy; raise filename, page metadata and pagination to 12px; darken badge foregrounds in `.live-workspace` and `.live-detail`; give the live search placeholder readable color. | DONE |
| T1 follow-up — cover the related placeholder | `apps/web/e2e/helpers/textContrast.ts` | Support `::placeholder` computed styles so the browser measures its actual foreground and painted background with the same luminance calculation. | DONE |
| T3 — verification and handoff | This report, feature record and handoff | Record failing-before/passing-after evidence, final outcomes, scope and the remaining live dependency gate. | DONE |

The repair reuses `--muted` for ordinary secondary text. Badge backgrounds and
their status labels remain consistent with the existing visual system; darker
foregrounds retain the gray/amber/green/red meanings. The portal needs an explicit
`.live-detail` scope because it is outside `.live-workspace` in the DOM.
Production JavaScript/API/session behavior and rollout flags were not changed.

## Verification

Commands ran from `apps/web` unless noted. Output paths are under the worktree's
ignored `.test-data/frontend-dashboard-documents/r1-fix/`.

| Command / check | Actual outcome |
| --- | --- |
| `npm run test:e2e -- --config playwright.workspace.config.ts --workers=1 --grep 'document list, empty' --output ../../.test-data/frontend-dashboard-documents/r1-fix/before` before CSS repair | **FAIL**, exit 1; all three new cases reproduce R1 at 390/768/1440px, including list/detail badges |
| `npm run test:e2e -- --config playwright.workspace.config.ts --workers=1 --grep contrast --output ../../.test-data/frontend-dashboard-documents/r1-fix/targeted` after the initial R1 repair | **PASS**, 6/6: original metadata cases plus new list/status cases |
| Same new-case command with output `r1-fix/placeholder-before`, after adding placeholder measurement and before fixing its color | **FAIL**, exit 1; the only remaining failing sample in each width is placeholder text at **2.375:1** |
| `npm run typecheck` on final source | **PASS**, exit 0 |
| `npm run build` on final source | **PASS**, exit 0; 114 modules, CSS 95.08 kB, JS 452.84 kB |
| `npm test -- --run` on final source | **PASS**, 252/252 in 16 files |
| `npm run test:e2e -- --config playwright.workspace.config.ts --workers=1 --output ../../.test-data/frontend-dashboard-documents/r1-fix/full-workspace --reporter=json` on final source | **PASS**, 22/22; zero skipped, unexpected or flaky; runner JSON/stdout/stderr saved |
| `npm run test:e2e -- --workers=1 --output ../../.test-data/frontend-dashboard-documents/r1-fix/demo` on final source | **PASS**, 7/7 existing demo/disabled-Auth cases |
| `git diff --check` and file preservation check (worktree root) | **PASS** |

Final browser total: **29/29** (22 workspace + 7 demo). Targeted/intermediate runs
are not added to that total. The repeated final checks followed the small
placeholder addition; the final run covers the resulting CSS and helper.
No threshold was lowered or assertion removed. No failure remains in the final
executed suites. Auth's separate fixture suite, proxy/Docker and live tests were
not rerun for this scoped CSS repair; earlier results remain historical evidence.

## Measured result

The final browser JSON contains **102 passing samples**: 45 from the original F1
metadata checks and **57 new samples** (19 per width). Every new sample is at
least 12px. The fixed areas have the same values at 390, 768 and 1440px.

| Area | Before | After |
| --- | --- | --- |
| Table headings | 2.586:1 | **5.207:1**, 12px |
| Page-count metadata | 2.673:1, 8px | **5.395:1**, 12px |
| Pagination | 2.885:1, 7–8px | **5.395:1**, 12px |
| Empty guidance | 3.109:1 | **5.395:1**, 12px |
| Search placeholder | 2.375:1 | **5.395:1**, 12px |
| Pending badge, list and detail | 4.160:1 | **5.620:1**, 12px |
| Processing badge, list and detail | 4.061:1 | **5.904:1**, 12px |
| Completed badge, list and detail | 4.024:1 | **5.927:1**, 12px |
| Failed badge, list and detail | 4.049:1 | **5.786:1**, 12px |

The overall minimum remains **5.083:1** for the original page description on the
page background. The new list/status measurements have minimum **5.207:1**.
Filename text remains dark and now measures 12px, consistent with its metadata.

Inspected final list and failed-detail screenshots at 390/768/1440px, plus the
390px empty-search view. The larger text fits, list content stays inside its
horizontal scroller, and the detail badge stays inside the modal. Automated
viewport and focus checks pass for all four statuses at every tested width.

Evidence includes `workspace-results.json`, raw `workspace.stdout.txt` and
`workspace.stderr.txt`, and `contrast-after.json` with every measured sample.
`before/` and `placeholder-before/` retain failing traces. Final screenshots are
in `full-workspace/` test directories, named `list-contrast-<width>.png`,
`status-contrast-<width>.png` and `empty-contrast-<width>.png`. All data is synthetic.

## Deviations, limitations and next action

- Small necessary extension: image inspection exposed the same inherited light
  color in the live search placeholder. Its actual contrast was reproduced at
  2.375:1, then fixed with the same token and added to regression measurements.
  The test helper gained pseudo-element support; there is no new dependency.
- Raising the filename alongside its page-count text keeps adjacent list
  metadata consistently readable. This stays within the approved readability
  repair. No product, authorization, schema or deployment decision changed.
- All approved implementation tasks are complete. R1's exercised acceptance
  conditions pass locally; no claim of exhaustive WCAG compliance is made.
- Review R2's real gateway/tenant-course/session/ACL checks remain unavailable
  at this base. Shared rollout remains off. Screen-reader, native zoom and
  non-Chromium coverage are still unverified.
- This completes Cook. Recommended next stage: **`$test`**, then **`$review`**.
  Do not replace the historical Review decision with an approval from these
  implementation checks alone.
