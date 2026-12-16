# P05 Frontend — TEST report

- **Task:** `2026-11-03-p05-frontend`
- **Stage:** TEST
- **Overall:** `FAIL` (unit suite has one failing regression test); E2E is `BLOCKED` by missing Chromium. Do not mark `READY_FOR_REVIEW` yet.
- **Branch/worktree:** `Linh`, `C:/Users/User/MyProjects/thanh-tam-tam-linh`
- **HEAD:** `6619a1d444a39ca8099f2b99e54a6ea37339192a` (unchanged)
- **Diff under test:** Cook changes in `apps/web/src/features/student/pages/StudentDocumentsPage.tsx` and `apps/web/src/app/App.test.tsx`; plan status `APPROVED`. No product code was edited during TEST.
- **Environment:** Node `v26.1.0`; npm `11.13.0`; Windows PowerShell. `apps/web/node_modules` and required root module paths were absent at start. `apps/web/package.json` and its lockfile declare all needed app dependencies, including React 19.2.6, Vitest 5.0.5, Testing Library, and Playwright 1.64.1. `apps/web/package-lock.json` was present and unmodified.

## 1. Git state and preservation

At test start and end, current branch/HEAD remained `Linh` / `6619a1d`. The two Cook frontend files were modified as expected. A pre-existing modification to `docs/documents/assignments/02-platform-saas-Duy-Tam.md` and pre-existing untracked content were preserved. No reset, clean, stash, branch switch, commit, push, merge, or rebase was used.

The only code-scope diff remains the two planned `apps/web` files. The Playwright attempt generated an untracked `apps/web/test-results/` directory containing `error-context.md` and `trace.zip`; it was left in place (no cleanup performed). `npm ci` populated ignored `apps/web/node_modules/`; it changed neither `package.json` nor `package-lock.json`.

## 2. Environment restoration

`npm ls --prefix apps/web --depth=0` before installation reported all 15 declared runtime/dev dependencies as `UNMET DEPENDENCY`; `apps/web/node_modules` did not exist and React/Vitest/Testing Library were also absent from root `node_modules`.

| Command | Exit | Result |
| --- | ---: | --- |
| `npm ci --prefix apps/web --no-audit --no-fund` | 0 | Installed 115 packages from the existing app lockfile. One transitive deprecation warning (`whatwg-encoding`); no manifest/lockfile changes. |

No new or undeclared dependency was added. Browser binaries are not present in the Playwright cache; no browser download was attempted.

## 3. Required checks

| Command | Exit | Result |
| --- | ---: | --- |
| `npm run typecheck --prefix apps/web` | 0 | **PASS** — `tsc -b --pretty false` completed. |
| `npm run build --prefix apps/web` | 0 | **PASS** — TypeScript and Vite production build completed; Vite transformed 91 modules. |
| `npm test --prefix apps/web -- --run` | 1 | **FAIL** — 29 tests total: 28 passed, 1 failed, 0 skipped; 1 unhandled error. Detail below. |
| `npm run test:e2e --prefix apps/web` | 1 (interrupted after launch error) | **BLOCKED** — Playwright could not launch Chromium because `chrome-headless-shell.exe` is absent at the configured Playwright cache path. The runner was interrupted with Ctrl+C after reporting the launch error and hanging without further output. |
| `git diff --check` | 0 | **PASS** — no whitespace errors in tracked diff. |

### Unit failure analysis

Failing test: `src/app/App.test.tsx > role-based demo routes > rejects unsupported files in the student personal library`.

The test first uses `Object.defineProperty(input, "files", { value: [File] })`, replacing the DOM `FileList` with a plain JavaScript array to simulate an unsupported extension. It then calls `user.upload` on that same input to test recovery. `user-event` expects a FileList with `.item()` and throws `TypeError: _input_files.item is not a function`; consequently, the `retry.pdf` assertion fails before the valid retry can exercise the UI. This is a regression-test harness failure introduced by the new test, not evidence that the application rejects a valid retry. The production recovery behavior remains unverified by this run.

Do not treat the existing validation rejection assertions earlier in that test as coverage of retry recovery. Return to COOK to repair the test setup (or use a separate input/valid FileList strategy) and rerun TEST.

## 4. Acceptance criteria

| Criterion | Status | Evidence / gap |
| --- | --- | --- |
| AC1 / test request 1: a new file cannot replace the selected file while processing. | **PASS (component test)** | The new `ignores a dropped replacement while personal document progress is active` test passed in the unit run. It asserts the input is disabled, dispatches a change event and a drop event with file B, and confirms file A remains the only added entry. A real browser picker interaction was not exercised. |
| AC2 / test request 2: drop during processing does not change A. | **PASS (component test)** | Same passing test confirms dropped B does not appear and A completes. |
| AC3 / test request 3: only one metadata item is added after completion. | **PASS (component test)** | Existing success test passed and asserts one `lecture.pdf` occurrence; mid-progress drop test passed and asserts only A in the list. |
| AC4 / test request 4: validation error allows reselecting a valid file. | **BLOCKED** | The invalid-extension rejection and empty-list assertions ran; the retry assertion failed because the test replaced FileList with an array. Valid retry behavior was not evaluated. |
| AC5 / test request 5: repeated submit does not duplicate. | **COVERAGE GAP** | The source disables the add button while processing, but no test asserts this button is disabled or attempts a repeated submission. The run does not prove the repeated-submit case. |
| AC6 / test request 6: demo disclosure remains accurate; no real upload/AI is claimed. | **PASS (unit/source)** | Passing tests assert metadata-only/no-upload copy; diff inspection shows only local UI-state guards and metadata callback use, with no API, fetch, or file transfer added. |
| AC7 / test request 7: existing screens and navigation do not regress. | **PARTIAL** | 28/29 unit tests passed, including role routing, student/teacher/admin navigation, chat states and citations. The full suite is not green due to the retry test failure; browser navigation smoke remains blocked by missing Chromium. |
| AC8: typecheck/build. | **PASS** | Both required commands exited 0. |
| AC9: E2E. | **BLOCKED** | Browser executable missing; exact Playwright launch error is in `apps/web/test-results/.../error-context.md`. |

## 5. Coverage gaps and environment limits

- The valid-file retry assertion does not currently run because the test supplies an array instead of a `FileList`; needs a test-only correction in COOK, then retest.
- Repeated submit is not directly asserted. Add a regression assertion only within the already-approved scope and rerun TEST.
- Browser keyboard/picker interactions and complete E2E navigation were not verified because Chromium is not installed. Unit assertions verify disabled semantics, not native browser behavior.
- No real async failure branch exists in this demo; no new simulated backend failure behavior was introduced or tested.

## 6. Files changed during TEST

- Created this report: `docs/reports/2026-11-03/2026-11-03-p05-frontend-test.md`.
- Appended the TEST record to `docs/handoffs/2026-11-03-p05-frontend.md`.
- Test-generated artifact left in place: `apps/web/test-results/` (`error-context.md`, `trace.zip`).
- No product source/test file was modified during TEST; no manifest or lockfile was modified.

## 7. Recommendation

**`BLOCKED` / return to COOK for a test-only correction**, then rerun the complete unit suite. Add direct repeated-submit coverage within the approved test scope. E2E can be retried once the configured Chromium executable is available; no browser download was attempted. Do not proceed to REVIEW until the unit suite passes and the remaining agreed checks are either completed or explicitly accepted as blocked.
