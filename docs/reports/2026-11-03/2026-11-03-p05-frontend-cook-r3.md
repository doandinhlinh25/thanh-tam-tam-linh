# P05 Frontend — COOK R3 (Input Regression)

- Task: `P05-frontend`
- Round/stage: `R3 / COOK`
- Branch: `Linh`
- HEAD: `6619a1d444a39ca8099f2b99e54a6ea37339192a` (matches reference)
- Approved plan: `docs/plans/2026-11-03/2026-11-03-p05-frontend-plan.md` (`Status: APPROVED`)
- Scope approved for R3: direct regression coverage for file-input replacement during demo processing.

## Change

Only code file changed in this round: `apps/web/src/app/App.test.tsx`.

Added `keeps the original file when a change event reaches the locked input during progress`. It selects `original.pdf`, starts demo processing, creates a browser-compatible `FileList` by calling `user.upload` on a temporary input, attempts `user.upload` on the actual disabled input, then dispatches a synthetic `change` event carrying that `FileList`. The test asserts that the original remains selected, the replacement is absent, completion adds only `original.pdf`, and the list has exactly one item.

The `user.upload` against the disabled control represents the user-level attempt but jsdom/browser testing-library prevents that interaction from changing the disabled input. The synthetic `fireEvent.change` deliberately bypasses native disabled-control interaction to exercise the React `onChange` handler's `uploading` guard. This is a handler-defense regression test, **not** E2E proof of native browser picker behavior. No array was assigned to `input.files`; both inputs use `File` objects and the replacement `FileList` is produced through `user.upload`.

## Checks run

| Command | Exit | Result |
|---|---:|---|
| `npm test --prefix apps/web -- --run src/app/App.test.tsx -t "keeps the original file when a change event reaches the locked input during progress"` | 0 | PASS — 1 passed, 21 skipped by filter. |
| `npm test --prefix apps/web -- --run src/app/App.test.tsx -t "keeps the original file|ignores a dropped replacement|adds selected student file metadata|rejects unsupported files"` | 0 | PASS — 4 passed, 18 skipped by filter. |
| `git diff --check` | 0 | PASS — no whitespace errors. |

This is a COOK quick check, not official TEST completion. Full suite, typecheck, build and E2E are not run in R3. Chromium was unavailable in TEST R2; native browser picker behavior remains unverified.

## Behavior and risks

- Observed in passing Vitest: the synthetic `change` with replacement `FileList` does not replace the original selection; simulated completion yields one original metadata entry and no replacement entry.
- Remaining limit: jsdom does not reproduce the browser's native file picker or trusted event path. E2E/native browser verification still requires a compatible Chromium binary.
- Product behavior and source files were not changed. No manifest, lockfile, P01–P04, P06, infrastructure, service or contract file was changed.
- Rollback: remove only the R3 `it("keeps the original file when a change event reaches the locked input during progress", ...)` test hunk from `App.test.tsx`; preserve all earlier P05 test changes. Remove this R3 report and handoff section only if rolling back the entire R3 artifact.

## Git preservation

Branch/HEAD were verified before editing. Existing P05 changes, P06 Gateway changes, Playwright artifacts and unrelated working-tree files were preserved. No Git history or branch operation was performed.
