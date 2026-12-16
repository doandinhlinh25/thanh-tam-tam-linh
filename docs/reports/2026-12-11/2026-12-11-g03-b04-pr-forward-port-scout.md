# Scout: G03-B04 PR15/17/18 target-specific integration

## 1. Request and scope

> “Xác định chức năng từ PR #15, #17 và #18 chưa có trên Linh. Không mặc định PR đã merge main đồng nghĩa đã tích hợp Linh.”

Inspect only. Target is `Linh` at requested baseline `c902d28b68252f1c4b77e2f508df9759bb22a3f8`. Do not merge `main`, merge the mixed PR18 integration branch, modify PRs, create a PR, commit, push, cherry-pick, or create a worktree/backup.

## 2. Project context

- Verified: `Linh` is the Node/TypeScript workspace plus the Java Document service and a React/Vite web workspace. Root scripts are in `package.json`; web scripts are in `apps/web/package.json`.
- Verified: Node coding conventions require JSDoc for exported public API, boolean service validation methods, named constants/configuration instead of hard-coded business values, and no temporary declarations inside loops. See `docs/development/coding-conventions.md`.
- Verified: GitHub's current `Linh` branch is still exactly `c902d28b68252f1c4b77e2f508df9759bb22a3f8`. Current GitHub `main` is `a5002d234f6655d39a2832fe1c40eac4e713825f`, newer than the local cached `origin/main` (`8638bf187141084b25b15f07760b88218703aedf`). Direct `git ls-remote` could not connect; live refs were verified via GitHub API instead.

## 3. Git state and baseline

- Branch/worktree: `Linh`, `C:/Users/User/MyProjects/thanh-tam-tam-linh`, HEAD `c902d28b68252f1c4b77e2f508df9759bb22a3f8`.
- The checkout has pre-existing modified, deleted, and untracked files, including user docs, gateway work, generated test output and `.worktrees/`. All are preserved; none was staged, cleaned, or edited.
- The requested branch `integrate/pr18-20261203` exists at `cefa1d03abe69d6a7240732ad55188a8fc11a2b2`. It has 14 commits beyond the target and a three-dot diff of 102 files (+9,950/−163). Its file set combines PR15 frontend files, PR17 Auth features/CI, PR18 Actor Delegation, and extra planning/documentation. It is not a safe PR18 unit.
- PR15, PR17 and PR18 merge commit SHAs are not ancestors of `Linh`. This does not alone rule out equivalent patches; tree/path inspection is required.

## 4. PR evidence and target comparison

| PR | GitHub metadata and feature | Evidence / review | Linh at baseline | Classification |
|---|---|---|---|---|
| #15 | Closed/merged. Author `Thanh-xyz`; base `main` at `8aaceec1c4d4958e69536c622ad78dc58825ad29`; head `b32b2eaa4c21952d9244de9217dac24bb9e35870`; merge `5c07ecf5ac096b6263e70ef597f1c6db91801435`. Adds fixture-only, course-scoped student chat states, retry, per-course drafts/history, feedback, accessible citations and responsive/a11y behavior. Explicitly no live API/auth/retrieval/backend. | PR description records Nov 20 typecheck/test (56/56), build, Chromium E2E (6/6), diff check, with implementation evidence at `f30b19f` and final docs at `b32b2ea`. GitHub API did not return workflow runs by these SHAs; PR review submissions, inline threads and discussion comments were empty. Treat test results as PR-description evidence, not independently verified current CI. | `StudentWorkspace.tsx` and existing student workspace pages exist, but PR15's `chatScenarios.ts` and its feature additions are not present in the Linh tree. Existing workspace is an overlap point, not proof of parity. | `NEEDS_RECONCILIATION` |
| #17 | Closed/merged. Author `tamduyngn`; base `main` at `8aaceec1c4d4958e69536c622ad78dc58825ad29`; head `6ac48a11031344d6a64db53345b677ea75325325`; merge `1333189a2fc8b021e93198d9ea1e00b2ea4e4b34`. Six Auth capabilities: logout-all, session management, self-profile, verified email change, TOTP/recovery MFA, login history. | Description/comment records exact-head CI success: run `46235409890`, 56/56 with no skips, build/typecheck pass, Auth-only scope pass. PR API reports no formal review submissions/inline threads; discussion notes reviewer was requested and human approval remained pending at that time. Seven inherited npm audit advisories noted (4 high, 3 moderate). | Auth feature files such as `mfa.service.ts`, `session.service.ts`, `profile.service.ts`, `login-history.service.ts`, and `auth-features` contract are absent from the Linh tree. Existing Auth baseline contains neighboring security behavior and must be reconciled file-by-file. | `NEEDS_REVIEW` |
| #18 | Closed/merged. Author `tamduyngn`; base `main` at `5da780ed2166ce1bf02c5a5ed40ede41be592991`; PR head points to mixed merge `cefa1d03abe69d6a7240732ad55188a8fc11a2b2`; merge `784be6a7b701d3c407eb3de192a7fc9412c4bb2a`. Feature commit reported in validation is `e0d00653f7a11e820d85a4a9d411dd69b2914f57`. Adds opaque Auth-issued scoped Actor Delegation, Tenant live course authorization, Java Document adapter, contracts/config/docs/regression tests. | PR description reports local tests (Node 31/31 and Java 27/27), typecheck/build and contract checks on feature commit; explicitly says CI on that head was not verified. API returned no workflow run on `e0d0065`; the later mixed branch head `cefa1d0` has a failed Auth workflow, which is not a clean PR18 test result. Review submissions, inline threads and discussion comments were empty. Security-sensitive; flags default off and rollout prerequisites are documented. | Actor Delegation contracts/services and delegated Document adapter are absent from Linh. Existing Tenant `CourseService` and Document authorization/upload paths are integration points requiring target-specific review. | `NEEDS_REVIEW` |

Changed file lists are the exact GitHub PR file lists. Full lists are retained in the PR-specific plan section below. GitHub references: [PR #15](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/15), [PR #17](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/17), [PR #18](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/18).

## 5. Existing implementation and relevant surfaces

- PR15 intersects `apps/web/src/features/student/pages/StudentWorkspace.tsx`, its tests, demo adapters, app tests, theme CSS and E2E. The web test commands are `npm run typecheck`, `npm test -- --run`, `npm run build`, and `npm run test:e2e` from `apps/web/`.
- PR17 changes Auth routes/controllers/services/models/migration/config, OpenAPI, package manifests and CI. Root Node verification commands are `npm run build`, `npm run typecheck`, `npm test`.
- PR18 spans Auth, Tenant, Document Java, OpenAPI/example, env examples and integration tests. It touches security/authz and requires Java Document tests as well as Node checks.
- No checks were run: task scope is inspection/planning only.

## 6. Commands / evidence gathered

- Git state: `git status --short --branch`, branch listing, worktree list, `git log`, `git show --stat`, `git diff --name-status`, `git rev-list --count`, and ancestry checks, with per-command `-c safe.directory=...` because Git otherwise rejects the checkout owner. All were read-only.
- GitHub connector: PR metadata/diffs, changed filenames, comments/reviews/threads, branch refs, commit statuses and workflow runs.
- Direct `git ls-remote origin ...`: failed due sandbox network connection to GitHub; live refs were obtained from GitHub API.
- No test/build/typecheck execution.

## 7. Risks, assumptions and open questions

- Verified: current local user-work is extensive. Any future implementation must preserve it and must not reuse `integrate/pr18-20261203` as an integration unit.
- Verified: PR18 branch head contains the combined scope, not just Actor Delegation. Plan from feature-specific files and commits, then reconcile against Linh.
- Unknown: target-specific tests and CI for any forwarded work; none were run in this investigation.
- Unknown: whether PR15 has any unrecorded formal review outside the available GitHub API submissions; available API returned none.
- Risk: PR17 and PR18 touch Auth service seams and should not be layered by broad merge. PR18 does not claim to depend on PR17; it does depend on existing Auth/Tenant service credentials and current-course authorization behavior.
- Risk: current `main` advanced well past the local cached ref. This plan is pinned to requested Linh baseline; recheck target HEAD before any later Cook.

## 8. Recommended next step

Proceed with a draft plan for three isolated, target-specific port candidates. Keep PR15, PR17 and PR18 file allowlists separate; do not bring unrelated commits or docs from the mixed branch. Prioritize PR15 reconciliation, then Auth review/reconciliation (#17), then Actor Delegation review and security-focused integration (#18). Each remains gated on independent review and target-specific tests; no push or PR is authorized by this investigation.
