# P05 Frontend Scout — R0 demo hardening

- **Task:** `2026-11-03-p05-frontend`
- **Stage:** SCOUT (the supplied prompt does not set `GIAI_DOAN`; its default is SCOUT)
- **Request:** “thực hiện các yêu cầu trong file `docs\prompts\ai01\linh\Thanh-Tam-Bo-Prompt-Nhieu-AI-R0-R1-v1.1\thanh-tam-bo-prompt-multi-ai-v1.1\R0-on-dinh-hien-trang\P05-frontend-prompt-v1.0.md`”
- **Branch/worktree:** `Linh`, repository root `C:/Users/User/MyProjects/thanh-tam-tam-linh`
- **HEAD/base observed:** `6619a1d444a39ca8099f2b99e54a6ea37339192a` (`Merge branch 'Linh-p03-document' into integrate/p03-document-r2-20261103`)
- **Scope:** inspect only; no application files changed. The report is the only artifact created.

## 1. Request and scope as understood

Perform P05's R0 hardening/refactor of the existing React demo only, without connecting real backend APIs or creating new product capability. Since no `GIAI_DOAN` was supplied, this turn is SCOUT and must stop after read-only investigation. P05 permits future code changes only under `apps/web/**`; workflow reports with this task's own ID are also permitted.

## 2. Project overview (verified)

`apps/web` contains an existing React 19 + TypeScript + Vite demo, React Router routes, Vitest/Testing Library unit tests and a Playwright smoke test (`apps/web/package.json`, `apps/web/README.md`, live file inventory). It contains student, teacher and organization-admin demo workspaces. The UI and state are described as synthetic and in-memory in `apps/web/README.md`.

The API map marks login, courses, personal documents, teacher documents, chat/history/feedback, admin evaluation/settings as mock-only and says the shared OpenAPI contract has no business paths (`docs/engineering/frontend-api-map.md`, `contracts/openapi/common.yaml`). Search of `apps/web/src` finds `requestApi` only in its shared implementation and client tests; no UI/business screen calls it. No `fetch(` appears in app source. Thus the demo has no observed business API request path.

The supplied materials include `docs/architecture/document.pdf`, a document-specific design artifact, and the AI-01 handbook. A complete V4 BRD+SAD artifact was not identified in the inspected project materials; treat broader V4 business requirements as **unknown** and do not infer new behavior from them.

## 3. Git state and ownership

`git -c safe.directory=C:/Users/User/MyProjects/thanh-tam-tam-linh status --short --branch` reports branch `Linh...origin/Linh`, with a tracked modification to `docs/documents/assignments/02-platform-saas-Duy-Tam.md` and numerous pre-existing untracked user artifacts (`.worktrees/`, `output/`, prompt trees, reports, handoffs and `docs/architecture/document.pdf`). All are out of P05's application-code scope and were preserved. The clean/dirty status for other ignored files was not assessed.

`git branch -vv`, `git log -10 --oneline` and `git worktree list` show many task branches/worktrees. `Linh` is at `6619a1d`; the local `main` worktree points at `8aaceec`, so this branch has integration commits beyond that local main. No branch or worktree was created. The initial Git status command without `-c safe.directory=...` was rejected by Git's dubious-ownership check; per-command safe.directory allowed read-only inspection without changing global configuration. Remote freshness was not tested; do not infer it from cached tracking refs.

## 4. Relevant files and AS-IS behavior

| File | Verified role / behavior |
| --- | --- |
| `apps/web/src/app/App.tsx` | Login/signup entry, in-memory demo session, role route matching, role mismatch redirect, logout and query cache clearing. |
| `apps/web/src/app/routes.ts` | Student, teacher and admin route maps; role home mapping. |
| `apps/web/src/features/demo/adapters/demoData.ts` | Seeded personas, fixed chat answers and explicitly synthetic personal-document answer/citation fixture. |
| `apps/web/src/features/student/pages/StudentWorkspace.tsx` | Course-scoped conversations; fixed answered/insufficient-evidence/error cases; local rating; assistant disclosure says fixture, no model/API, selected file unread. |
| `apps/web/src/features/student/pages/StudentDocumentsPage.tsx` | PDF/DOCX metadata-only flow, simulated progress/cancel, no transfer; disclosure explicitly states only name/format/size are kept in session and file content is not uploaded/analyzed. |
| `apps/web/src/features/teacher/pages/TeacherWorkspace.tsx` | Assigned-course mock document/feedback workspace. |
| `apps/web/src/features/auth/components/AuthPage.tsx` | Seeded demo entry and temporary signup; login/signup forms and demo-only language. |
| `apps/web/src/shared/api/apiClient.ts` | Generic same-origin/gateway envelope client; no observed business-screen usage. |
| `apps/web/src/app/App.test.tsx` | Existing tests for role routes, signup constraints, unsupported personal file, simulated cancel/completion, teacher course scoping, evaluation fixtures, chat states/citations/feedback and role URL mismatch. |
| `apps/web/e2e/demo.smoke.spec.ts` | Browser smoke for student entry and personal library route. |
| `apps/web/README.md` | Documents demo boundaries, public sample accounts, commands, app structure and API contract limitation. |

No nested `AGENTS.md` was found under `apps/`. The root guidance supplied by the user and `docs/workflow/README.md` require one stage per request; the P05 prompt's exact stage rules take precedence for this task. Frontend TypeScript follows the live codebase conventions rather than the Node-only `docs/development/coding-conventions.md` where they differ.

## 5. Scout observations (verified vs. candidate)

1. **Verified: demo-only boundaries are already explicit.** Personal document page and assistant both say file content is not uploaded/read and no real model/API is called. Personal-document answers and citations are visibly synthetic in `demoData.ts` and `StudentWorkspace.tsx`. No change is justified to this behavior based on inspection.
2. **Candidate UX inconsistency: selected file can be changed while simulated upload runs.** In `StudentDocumentsPage.tsx`, the hidden file input is not disabled during `uploading`, the drop-zone drop handler remains active, and `selectFile` has no uploading guard. The timer closure later commits metadata from the original upload selection and clears current selection. A user can therefore pick/drop another file mid-progress, see it selected, then have it disappear when the original simulation completes. This is inside P05 scope; add a focused regression test if approved for implementation.
3. **Verified: explicit user-facing status coverage exists for chat.** `answered` only renders fixture citations when present; insufficient evidence and simulated technical error have distinct status labels. Existing tests cover refusal/error separation and fixed citations. No unsupported status regression was demonstrated by source inspection.
4. **Unknown: visual/keyboard behavior in a real browser.** Source contains accessible labels, button semantics, live chat log and responsive stylesheet, and unit tests cover representative flows. No browser walkthrough or automated baseline was run during this read-only scout; source alone does not prove responsive rendering or keyboard/focus behavior.
5. **Verified: no checked-in business API contract is available for frontend integration.** `contracts/openapi/common.yaml` is empty of paths and the API map marks production operations as contract-blocked. P05 explicitly forbids wiring them in this R0 task.

These are observations, not a claim that the product has been fully tested. No additional defect is recommended from this scout without a reproducer or test evidence.

## 6. Available checks and baseline

From `apps/web/package.json`:

- `npm run typecheck --prefix apps/web`
- `npm run build --prefix apps/web`
- `npm test --prefix apps/web -- --run`
- `npm run test:e2e --prefix apps/web`

The unit test source inventory includes `App.test.tsx`, `apiClient.test.ts`, and `queryClient.test.ts`; Playwright has `demo.smoke.spec.ts`. **Baseline results: NOT RUN** in this SCOUT. No dependency installation or code/test execution was done. Root npm scripts cover Node workspaces and are not the frontend checks.

## 7. Constraints, risks, assumptions, open items

- Preserve all pre-existing tracked/untracked work described above.
- Allowed future source/test changes: `apps/web/**` only. Do not change root package/lock files, `contracts/**`, services, infrastructure or root `test/**`.
- Do not create real API requests, persistent session state, file upload/OCR, model-backed answers, or authorization claims.
- The sole concrete implementation candidate found is the mid-progress file-selection inconsistency in `StudentDocumentsPage.tsx`; it should be included in a future approved plan only if the coordinator accepts it.
- Full V4 BRD+SAD requirements are not established from the inspected files; avoid new business interpretations.
- There is no task-specific approved plan. Therefore COOK is not authorized by the prompt's gate yet.

## 8. Recommended next step

Review this scout and choose **PLAN** to decide whether to fix the file-selection inconsistency, or stop if the current demo is sufficient. If selecting PLAN, keep it narrowly scoped to `apps/web/src/features/student/pages/StudentDocumentsPage.tsx` and its in-scope regression test, with criteria that the selected file cannot change during simulated upload (or that any allowed behavior remains internally consistent), demo disclosure stays accurate, and no business API is called. COOK must wait for a plan marked `Status: APPROVED`.
