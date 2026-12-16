# Plan: P05 Frontend — khóa lựa chọn tệp trong lúc mô phỏng

- Task ID: `2026-11-03-p05-frontend`
- Status: `APPROVED`
- Inputs: `docs/prompts/ai01/linh/Thanh-Tam-Bo-Prompt-Nhieu-AI-R0-R1-v1.1/thanh-tam-bo-prompt-multi-ai-v1.1/R0-on-dinh-hien-trang/P05-frontend-prompt-v1.0.md`; `docs/reports/2026-11-03/2026-11-03-p05-frontend-scout.md`; `AGENTS.md`; `docs/workflow/README.md`
- Baseline: branch `Linh` at `6619a1d444a39ca8099f2b99e54a6ea37339192a` (current HEAD reverified on 2026-11-03)

## 1. Objective and background

Fix a verified UI state inconsistency in the existing student personal-document demo. While simulated progress is running, the file input and drop target still accept another file, although the completion callback uses the file captured when processing started and then clears the current selection. Keep the existing metadata-only demo behavior, course scoping, progress, cancel, and copy. No backend, business behavior, or new upload capability is introduced.

## 2. Scope and non-goals

**In scope:** prevent file selection changes during the existing simulated operation, hold the started file stable through completion, and add focused regression coverage in the existing frontend test suite.

**Out of scope:** actual file transfer, OCR, persistence, backend/API integration, new asynchronous failure state, changes to chat/evaluation/auth, shared contracts, services, root tests or package manifests. Do not fix any other SCOUT observations without a separate approved plan.

## 3. Current-state findings

- **Verified:** `StudentDocumentsPage` owns `selectedFile`, `uploading`, `progress`, `inputRef`, and `timerRef` (`apps/web/src/features/student/pages/StudentDocumentsPage.tsx`, lines 19–25).
- **Verified:** the “Đổi tệp” button is disabled during `uploading`, but the hidden file input has no `disabled` binding; the drop target always calls `selectFile` (`StudentDocumentsPage.tsx`, current lines 29–40 and 88–91). `selectFile` has no in-progress guard.
- **Verified:** `startUpload` starts a 90ms interval. Its closure uses the original `selectedFile` at completion, invokes `onAddDocument`, then sets current selected file to null (`StudentDocumentsPage.tsx`, current lines 50–73). This makes a newly selected file appear during progress, then disappear without being added when the original operation completes.
- **Verified:** `onAddDocument` in `StudentWorkspace` stores only file metadata in in-memory state and marks it `demoOnly`; the page disclosure says file content is not uploaded or analyzed (`apps/web/src/features/student/pages/StudentWorkspace.tsx`, `addPersonalDocument`; `StudentDocumentsPage.tsx`, current line 80).
- **Verified:** existing App tests cover unsupported extension validation, cancellation without adding, and successful demo completion, but not changing the selected file mid-progress or repeated submission (`apps/web/src/app/App.test.tsx`).
- **Verified:** this simulation has no asynchronous operation rejection/error branch. An invalid extension is a validation failure and Cancel is an existing abort path; neither should be mislabeled as a backend failure.
- **Git/compatibility verified:** current branch is `Linh` at `6619a1d`; it has a pre-existing tracked change in `docs/documents/assignments/02-platform-saas-Duy-Tam.md` and existing untracked work. `git diff --name-status 8aaceec..HEAD -- apps/web` is empty. P01 auth (`a3ae98f`), P02 tenant (`19cdf7e`), P03 document review (`092f5a0`) and P04 chat (`c60e189`) integration commits do not change `apps/web`; this plan has no overlapping P01–P04 file ownership.
- **Not verified / not a defect in scope:** real-browser responsive/keyboard behavior was not tested in SCOUT. No further issue is carried from SCOUT absent a reproducer. `contracts/openapi/common.yaml` has no business paths and P05 prohibits wiring one.

## 4. Proposed design

Use the smallest local guard at the existing selection boundary and preserve the exact file for the timer callback:

1. In `selectFile`, ignore selection attempts while `uploading` is true. Bind `disabled={uploading}` to the hidden file input and ignore drop events while uploading, so both picker and drag/drop paths visibly/behaviorally respect the busy state.
2. In `startUpload`, capture the selected `File` in a local constant after validation and use that captured file for metadata at completion. This makes the async operation's input explicit and stable even if future UI events are introduced.
3. Keep the existing cancel path and interval lifecycle. Do not add a fabricated async failure path; test unsupported file validation and cancellation as the failure/abort cases the current demo actually supports.
4. Extend `App.test.tsx` for busy-time picker/drop attempts, one successful completion with the original file only, unsupported-file rejection, cancellation, and repeat-submit behavior. Use fake timers only if they can be integrated without making user-event timing brittle; otherwise use the existing timeout-based pattern. Assert observable UI/callback outcome rather than implementation details.

Alternative considered: allow switching the selection and queue the new item after current completion. Rejected because it invents queue semantics and changes product behavior. Merely capturing the old `File` without preventing changes would leave the misleading selected-file display until it vanishes. The selected approach retains existing single-operation behavior and makes the UI consistent.

## 5. Files and components affected

| Path | Change | Task |
| --- | --- | --- |
| `apps/web/src/features/student/pages/StudentDocumentsPage.tsx` | Guard/disable picker and drop selection while busy; capture operation file for completion. Preserve current metadata-only callback and copy. | T1 |
| `apps/web/src/app/App.test.tsx` | Add regression assertions for busy-time file change, successful completion, validation failure, cancellation and repeated submit using existing behavior. | T2 |

No other files are planned. Specifically, no changes to `StudentWorkspace`, API client, `apps/web/package.json`, lockfiles, root tests, contracts, backend, or P01–P04 files.

## 6. Ordered implementation tasks

| ID | Task | Files | Verify with | Expected | Depends on |
| --- | --- | --- | --- | --- | --- |
| T1 | Guard file selection during active simulation through the input, drop path, and selection handler; capture the started file for interval completion. | `apps/web/src/features/student/pages/StudentDocumentsPage.tsx` | Inspect each selection entry point; run focused component/App regression test in T2. | In-progress operation retains one stable selected file and completion creates its metadata exactly once. | None |
| T2 | Add regression cases for mid-progress alternate file attempts, successful original-file completion, invalid extension, cancel, and repeated submit. Keep tests within existing App test conventions. | `apps/web/src/app/App.test.tsx` | `npm test --prefix apps/web -- --run` (or focused Vitest test command supported by installed Vitest); inspect result and test count. | Regression tests fail against the observed bug where applicable and pass after T1; error/cancel paths add no document; repeated action yields one record. | T1 |

Tasks are sequential because T2 verifies T1. No parallel agents or shared-file coordination are planned.

## 7. Dependencies and prerequisites

- No service/API/backend dependency; no contract prerequisite.
- Existing frontend dependencies and scripts are declared by `apps/web/package.json` (React, Testing Library, Vitest, Playwright). No package installation or manifest change is planned.
- Before COOK, recheck Git status and isolate implementation from the dirty worktree as required by P05 (“branch/worktree riêng”). The requested target branch is `Linh`; because it currently contains unrelated working changes, do not overwrite or carry those changes into implementation. Resolve the exact isolated worktree/branch choice before edits, based on commit `6619a1d`, and preserve the current `Linh` worktree. No branch/worktree operation is authorized by this PLAN stage.
- P01–P04 compatibility check: aggregate diff from local `main` commit `8aaceec` to current `HEAD` reports no `apps/web` paths. Recheck at COOK in case branch state advances.

## 8. Testing and verification strategy

| Acceptance criterion | Check | Level (unit/integration/e2e/manual) |
| --- | --- | --- |
| AC1: While progress is active, alternate picker/drop selection cannot replace the in-flight file or create an inconsistent displayed selection. | Regression test starts with file A, attempts file B through available UI paths, confirms A remains the in-flight item, and after completion only A appears in the list. | Component/integration (Testing Library) |
| AC2: Successful simulation continues to add exactly one metadata-only entry for the originally selected file and keeps the existing disclosure. | Assert one visible list entry, correct original name/format/size and metadata-only copy after completion. | Component/integration (Testing Library) |
| AC3: Existing validation failure and cancellation do not add an entry; repeated submission during progress does not duplicate it. | Invalid-extension alert and empty list; cancel alert and empty list; busy submit control disabled; after completion one matching row. | Component/integration (Testing Library) |
| AC4: No file bytes are uploaded/read, no business API is called, and demo disclosure remains accurate. | Review implementation diff for no transport/API additions and assert current disclosure in regression flow. Existing source search found no UI `fetch`/`requestApi` usage. | Source review + component test |
| AC5: TypeScript/build and full frontend unit suite remain valid. | `npm run typecheck --prefix apps/web`; `npm run build --prefix apps/web`; `npm test --prefix apps/web -- --run`. Record each actual outcome; do not claim PASS before execution. | Build/typecheck/unit |
| AC6: Browser smoke is reported accurately if available. | `npm run test:e2e --prefix apps/web`; if browser/server permission or install blocks it, report NOT RUN with exact reason; do not install a browser as part of the fix without approval. | E2E (conditional) |

No tests were run in PLAN; baseline remains NOT RUN as recorded in SCOUT.

## 9. Risks and mitigations

- **Risk:** picker is hidden and opened by a button, so tests might not model a real picker dialog. **Mitigation:** assert disabled input and exercise the drop handler with a synthetic `File`; use user-event for normal selection and completion.
- **Risk:** timer-based tests may be slow or flaky. **Mitigation:** prefer deterministic fake timers if supported by the test setup; otherwise use existing `findByText` timeout pattern and clean up/unmount to clear intervals.
- **Risk:** blanket UI changes could imply a real upload. **Mitigation:** preserve “mô phỏng”, metadata-only, no-transfer/no-analysis copy and existing callback shape.
- **Risk:** unrelated changes in dirty `Linh` tree. **Mitigation:** no edits in this stage; require isolated approved implementation context before COOK and preserve user files.
- **Risk:** changes from P01–P04 arrive in parallel. **Mitigation:** they currently have no `apps/web` diff; recheck immediately before COOK.
- **No async failure state:** do not invent one. The current validation rejection and user cancellation cover existing unsuccessful paths.

## 10. Acceptance criteria

- [ ] **AC1:** During the mock progress state, file picker and drop attempts cannot replace the selected in-flight file.
- [ ] **AC2:** Completing the operation adds exactly one metadata-only entry for the original file; no second attempted file is silently lost or falsely represented.
- [ ] **AC3:** Unsupported file validation and Cancel each leave the library unchanged; repeated submit during active progress creates no duplicate.
- [ ] **AC4:** Metadata-only/session-only disclosures remain; there is no real request, file-byte transfer, or new product behavior.
- [ ] **AC5:** Frontend typecheck, build and unit tests are run and results recorded accurately.
- [ ] **AC6:** E2E is run if the configured browser environment is available; otherwise reason and NOT RUN are recorded.

## 11. Rollback or recovery

Revert only the T1/T2 hunks in the two listed `apps/web` files from the isolated P05 change. Keep the prior demo flow and existing tests intact. Do not use reset/checkout commands that can discard unrelated work. If the test change reveals a broader issue, stop and revise the plan instead of extending scope.

## 12. Completion checklist

- [ ] All approved tasks are completed or explicitly deferred with approval
- [ ] Acceptance criteria verified by `$test` with evidence
- [ ] `$review` decision recorded
- [ ] No docs/config/contracts/services changes beyond the authorized P05 plan
- [ ] Handoff updated if the task spans stages; no handoff was needed for this standalone PLAN artifact
