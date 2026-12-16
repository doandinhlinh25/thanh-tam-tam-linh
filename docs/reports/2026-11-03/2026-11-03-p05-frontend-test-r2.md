# P05 Frontend — TEST R2

- Task ID: `P05-frontend`
- Stage: `TEST R2`
- Overall status: `BLOCKED`
- Branch: `Linh`
- HEAD: `6619a1d444a39ca8099f2b99e54a6ea37339192a` (matches reference)
- Approved plan: `docs/plans/2026-11-03/2026-11-03-p05-frontend-plan.md` (`Status: APPROVED`)
- Scope: independent verification after COOK R2; no product, test, manifest, or lockfile edits.

## Inputs and environment

Read the P05/v1.0 prompt, `AGENTS.md`, `docs/workflow/README.md`, repository TEST skill and frontend-testing skill, approved plan, TEST R1 report, P05 handoff, the two changed frontend files, and the Playwright smoke spec.

- Node: `v26.1.0`
- npm: `11.13.0`
- `npm ls --prefix apps/web --depth=0`: exit 0; all declared app dependencies are present, including React 19.2.6, Vitest 5.0.5, Testing Library and Playwright 1.64.1.
- Playwright's configured Chromium executable check: `C:\Users\User\AppData\Local\ms-playwright\chromium-1248\chrome-win64\chrome.exe` absent. The E2E launcher subsequently reported the missing headless executable `chromium_headless_shell-1248\chrome-headless-shell-win64\chrome-headless-shell.exe`.

## Git and preservation

At start and after checks, branch and HEAD remained unchanged. The two P05 frontend files were already modified before this TEST R2 and were not edited. `apps/web/package.json` and `apps/web/package-lock.json` have no diff. Existing `apps/web/test-results/` was preserved. E2E output was directed to a new directory under `%TEMP%` so Playwright would not clear the existing artifacts.

Other pre-existing working-tree changes (including P06 Gateway, documentation, worktrees and untracked artifacts) were left untouched. No commit, push, merge, rebase, reset, clean or stash was performed.

## Required commands

| Command | Exit | Result |
|---|---:|---|
| `npm run typecheck --prefix apps/web` | 0 | **PASS** — `tsc -b --pretty false` completed. |
| `npm run build --prefix apps/web` | 0 | **PASS** — Vite transformed 91 modules and completed the production build. |
| `npm test --prefix apps/web -- --run` | 0 | **PASS** — 3 test files passed; 29 tests passed, 0 failed, 0 skipped. This was a full unit run, not the COOK R2 focused run. |
| `npm run test:e2e --prefix apps/web -- --output "$env:TEMP/p05-frontend-test-r2-playwright-output-2"` | 1 | **BLOCKED** — 1 smoke test discovered, 0 passed, 1 could not launch because Playwright's Chromium headless executable is absent. No browser installation was attempted. The output directory was isolated under `%TEMP%`. |
| `git diff --check` | 0 | **PASS** — no whitespace errors reported. |

## Acceptance and regression evidence

| Criterion | Status | Evidence |
|---|---|---|
| File input cannot replace A during processing | **COVERAGE GAP** | `App.test.tsx` asserts the file input and “Đổi tệp” button are disabled. It does not attempt a change/upload against that same input during processing and assert that A is retained. Per instruction, disabled attributes alone do not prove the behavior. |
| Drag-and-drop B during processing does not change A | **PASS** | Executed test `ignores a dropped replacement while personal document progress is active`: creates B in a real `FileList`, dispatches a drop to the active drop zone, asserts B absent and A retained through completion. |
| Completion adds only original file metadata | **PASS** | Executed `adds selected student file metadata after the demo progress completes`: after simulated completion, only one `lecture.pdf` entry is present. Drop test also verifies the completed list item is A, not B. |
| Validation failure allows valid reselection | **PASS** | Executed `rejects unsupported files in the student personal library`: uploads `.txt`, checks validation alert/empty library, then uploads `retry.pdf` through `user.upload`; retry appears and alert clears. |
| Repeated submit does not create duplicate document | **PASS (component interaction)** | The completion test attempts a user click on the disabled in-progress submit button, asserts progress remains, then asserts exactly one `lecture.pdf` entry after completion. The interaction is run by the full Vitest suite. |
| No real upload or new business backend request | **PASS (scope/source inspection)** | The changed component's completion callback passes only `{name, courseId, format, size}` metadata to `onAddDocument`; component contains no `fetch`, `XMLHttpRequest`, `axios` or `apiClient` call. No network assertion was run in a real browser. |
| UI clearly discloses demo-only behavior | **PASS** | Executed component tests assert “Mô phỏng demo” and “Chỉ là metadata demo; chưa được tải lên, đọc hoặc đưa vào AI.” |
| Existing screens/navigation have no unit regression | **PASS (unit scope)** | All 29 tests in all 3 Vitest files passed. Browser navigation E2E remains blocked. |
| E2E smoke navigation | **BLOCKED** | Test was discovered but Chromium could not launch due to absent Playwright headless executable. |

## Coverage gaps and risks

1. The required direct file-input replacement attempt during progress is not asserted. The source has a selection guard and disabled input, but this report does not infer behavior from those alone. This is the main P05 coverage gap.
2. E2E navigation is unverified until a compatible Chromium executable is available. No browser was installed by this TEST run.
3. No browser-native picker or keyboard interaction, nor real network monitoring, was performed. Business API integration is explicitly out of scope; source inspection found no new request path.

No observed unit, typecheck, build, or diff-check failure. Overall remains `BLOCKED` because the specified E2E could not execute and a required input-change behavior lacks a direct assertion.

## Files changed during TEST R2

- Created this report.
- Appended this TEST R2 record to `docs/handoffs/2026-11-03-p05-frontend.md`.
- No product code, test code, manifest, lockfile, service, contract, or infrastructure file was changed.
- Existing `apps/web/test-results/` remains untouched; E2E diagnostics were written under `%TEMP%`.

## Conclusion

`BLOCKED` — full unit suite, typecheck, build and `git diff --check` passed. E2E was blocked by missing Chromium, and the direct input-change-during-progress criterion remains a coverage gap. Stop after TEST R2; do not proceed to REVIEW or Git integration.
