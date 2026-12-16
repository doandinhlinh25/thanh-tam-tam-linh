# PR #13 / #14 safe integration — Scout — 2026-11-19

## 1. Request and scope

> “Tích hợp an toàn PR #13 Auth và PR #14 Tenant trên nhánh riêng từ HEAD mới nhất của `Linh`; bắt đầu SCOUT, tiếp theo lập PLAN DRAFT, rồi dừng chờ phê duyệt.”

Phạm vi lượt này chỉ gồm kiểm tra read-only và lập kế hoạch DRAFT. Không tạo branch/worktree, không tích hợp commit, không sửa source, không chạy test, không merge/push. Các thay đổi hiện có trong worktree và các worktree khác được bảo toàn.

## 2. Project overview relevant to this task

- **Verified:** Auth và Tenant là Node.js/TypeScript services trong workspace gốc; Auth sở hữu xác thực/session, Tenant sở hữu membership/course ACL. Mỗi service sở hữu database riêng và giao tiếp qua API/event, không truy cập database service khác (`README.md`; `docs/architecture/service-boundaries.md`).
- **Verified:** Coding conventions yêu cầu public API có JSDoc; service validation trả `boolean`; không hard-code các giá trị có tên; không tạo biến tạm trong loop; lỗi HTTP dùng `ServiceError`/response formatter (`docs/development/coding-conventions.md`).
- **Verified:** Các script hiện có gồm `npm run build`, `npm run typecheck`, `npm test`, `npm run test:platform`; `npm test` gọi build, unit/workspace tests và platform integration tests (`package.json`). Không chạy lệnh test trong Scout.
- **Verified:** `contracts/openapi/common.yaml` hiện có `paths: {}`. PR #14 thêm contract riêng `contracts/openapi/tenant-authorization.v1.yaml`.

## 3. Git state and source snapshot

- Repository: `https://github.com/doandinhlinh25/thanh-tam-tam-linh.git` (đối chiếu `git remote -v`).
- Local branch/HEAD: `Linh` at `9b7b9104799e0a6c60e1a9c33c7324cb0a021c26`.
- **Remote verified during this Scout** via read-only `git ls-remote`: `origin/Linh` = `9b7b9104799e0a6c60e1a9c33c7324cb0a021c26`.
- PR #13: open, non-draft, base `Linh` at `9b7b910…`, head `cb37c9bb58576b9a182bbf355935f14c8715a30e`; one commit, 3 files. Its parent is the base SHA.
- PR #14: open, non-draft, base `Linh` at `9b7b910…`, head `63490ba66c110181fc896d948e51aa3203dd591b`; one commit, 13 files. Its parent is the base SHA.
- Merge-base: GitHub commit metadata verifies each PR head is a direct child of the same `9b7b910…` base, so the common ancestor with the observed `Linh` is that SHA. The PR objects are not in the local object database; local `git merge-base` could not independently compute this without fetching.
- PR merge metadata reported `mergeable: true` / `clean`; this is not treated as code acceptance. Both PRs have no submitted reviews, no check runs, and commit status is `pending` with zero statuses at observation time. The PR descriptions report a combined 28-test pass, but that is self-reported and was not rerun here.
- Backup branch and integration branch do not exist yet. They must be created only after plan approval and immediately rechecking the base.
- Main worktree is **not clean**. Tracked edits: `docs/documents/assignments/02-platform-saas-Duy-Tam.md`, `infrastructure/gateway/README.md`, `infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua`, `infrastructure/gateway/opa/policies/authz_test.rego`. Numerous untracked paths include `.github/`, `.worktrees/`, `apps/web/test-results/`, reports/plans/handoffs/prompts and `output/`. None were changed.
- `git worktree list` shows active Auth/Tenant/Chat/Document/frontend/integration worktrees. Status inspection found untracked old reports/plans in some worktrees and edits in detached `p05-ff-preflight-r1` to `apps/web/src/app/App.test.tsx` and `apps/web/src/features/student/pages/StudentDocumentsPage.tsx`; all are outside this task. No worktree was changed.
- Git initially rejected the repository due to `dubious ownership`. Read-only Git was then invoked with per-command `-c safe.directory=...` (or `-c safe.directory=*` for worktree status). No global Git configuration was changed.

## 4. PR contents and current implementation

### PR #13 — Auth

Remote PR API confirms these exact changed paths:

1. `services/auth-service/config/auth-reason.config.ts` (added): `SESSION_INVALID`, `SERVICE_CREDENTIAL_INVALID`.
2. `services/auth-service/controllers/internal.controller.ts`: introspection returns `SESSION_INVALID` for JWT errors and `ServiceError(401)`; other failures continue through `errorResponse`.
3. `services/auth-service/middlewares/security.middleware.ts`: invalid service bearer returns `SERVICE_CREDENTIAL_INVALID`.

**Verified baseline behavior:** `introspect` currently catches `jwt.JsonWebTokenError` as 401 and otherwise delegates to `errorResponse` (`services/auth-service/controllers/internal.controller.ts:9-22`). `AuthService.getIdentity` uses `ServiceError(401)` for invalid claims, revoked/inactive account/authVersion and changed Super Admin config (`services/auth-service/services/auth.service.ts:78-142`). `verifyService` currently responds 401 without a reason code (`services/auth-service/middlewares/security.middleware.ts:87-101`) and is mounted before the introspection controller (`services/auth-service/routes/internal.route.ts:7-8`). In the introspection call path, known 401 cases are session/token failures; no non-session `ServiceError(401)` was found on that path. The change still needs review to ensure this remains true if the controller call graph changes.

### PR #14 — Tenant

Remote PR API confirms 13 changed paths:

- Contract/docs: `contracts/openapi/tenant-authorization.v1.yaml`, `services/tenant-service/CHAT-AUTHORIZATION.md`, `docs/plans/2026-11-17/chat-tenant-auth-contract.md`, `docs/reports/2026-11-17/2026-11-17-chat-tenant-auth-contract.md`.
- Tenant code: `services/tenant-service/config/auth-reason.config.ts`, `controllers/internal.controller.ts`, `helpers/auth.helper.ts`, `helpers/error.helper.ts`, `middlewares/security.middleware.ts`, `routes/internal.route.ts`, `services/authorization.service.ts`, `validates/internal.validate.ts`.
- Integration tests: `test/platform.integration.ts`.

The patch adds service-authenticated `POST /internal/authorization/context` (Chat credential + Auth-verified session + active tenant and membership; no invented course); distinguishes incoming service credential failures from sessions and Tenant-to-Auth dependency/protocol failures; carries `csrfVerified` and returns `CSRF_INVALID` for invalid forwarded CSRF; adds `feedback:write` to the existing course action validator; keeps `courseId` required for course checks; adds contract/docs and integration cases.

**Verified baseline gaps:** `AuthClient.request` currently maps every Auth 401 to “invalid session” (`services/tenant-service/helpers/auth.helper.ts:12-45`), so service-credential failure and malformed upstream 401 are indistinguishable. The course validator currently omits `feedback:write` (`services/tenant-service/validates/internal.validate.ts:5-10`) although `CourseService.canAccessCourse` already recognizes it (`services/tenant-service/services/course.service.ts:31-60`). Current internal routes have course check/quota routes but no no-course authorization context (`services/tenant-service/routes/internal.route.ts:1-31`).

### Dependency and overlap

Both PRs are single commits from the same base. PR #13 adds the Auth reason codes that PR #14 consumes. Apply Auth first, then Tenant. No changed path overlaps between PRs. PR #14 also adds documentation/historical plan/report files; those exact files must remain explicitly listed in the approved plan before inclusion.

## 5. Architecture check

- **Auth ownership — Verified:** Auth owns credential/session identity and introspection; Tenant obtains identity through Auth API, not another service's database (`docs/architecture/service-boundaries.md`; `docs/architecture/kong-opa-authorization.md`).
- **Tenant ownership — Verified:** Tenant owns tenant, membership, roles and course authorization; the PR context lookup reads Tenant's own tenant/membership models.
- **Service-to-service authorization — Verified in patch:** internal routes require named service credentials; Tenant-to-Auth uses its own `AUTH_TENANT_TOKEN`; the new context response does not return credential/hash material.
- **Membership and course ACL — Verified in patch:** no-course context checks active tenant and active membership; existing course authorization remains a separate check with required `courseId` and existing `CourseService` ACL.
- **Database boundaries — Verified:** no changed PR path accesses another service database; `AuthClient` calls Auth HTTP API.
- **CSRF/Origin — Verified with boundary:** new Tenant internal context verifies a forwarded CSRF token when present and reports absence as `csrfVerified: false`. The PR contract leaves public Origin validation and requiring `csrfVerified: true` for mutations to Chat. Chat is out of scope, so this is not evidence that Chat public mutations are protected.
- **Gateway/OPA — Verified from docs and static configuration:** architecture requires default-deny and no public internal endpoints; current checked-in Kong routes are separate and no `/internal` route is defined. Gateway was not exercised end-to-end. Root gateway files already have user edits and are excluded from this task.
- **PDF architecture — Verified:** `docs/architecture/document.pdf` contains 41 extractable pages. Pages 4, 23, 26 and 31 describe database-per-service, Auth identity, Tenant membership/course authorization and internal service API boundaries; pages 20/21 and 26 emphasize tenant isolation and that platform admin does not imply course access. The PDF labels the future design as proposed/TO-BE; it is architectural guidance, not proof of runtime behavior.

## 6. Findings

| PR | File:line | Severity | Finding | Evidence | Fix | Test | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| #13 | `services/auth-service/controllers/internal.controller.ts:9-22` | Medium | Introspection has no stable reason code; proposed catch maps any `ServiceError(401)` in this call path to session invalid. | Baseline code and `AuthService.getIdentity` 401 cases at `services/auth-service/services/auth.service.ts:78-142`; known cases are invalid/revoked session identity. | Add reason codes; verify only session-related 401 can reach this catch. | Missing/expired/revoked session; invalid internal credential; non-session 401 regression if any new path is introduced. | No current non-session `ServiceError(401)` confirmed; reviewer gate required. |
| #13 | `services/auth-service/middlewares/security.middleware.ts:87-101` | Medium | Invalid/missing service bearer has 401 but no machine-readable distinction. | Baseline middleware responds without `reasonCode`; mounted before introspection. | Add `SERVICE_CREDENTIAL_INVALID`. | Wrong/missing bearer returns 401 reason code; session remains distinct. | PR patch addresses; not executed. |
| #14 | `services/tenant-service/helpers/auth.helper.ts:12-45` | High | Every upstream Auth 401 is currently treated as user session invalid, including service credential or protocol errors. | Baseline helper maps status 401 unconditionally. | Parse known Auth reason codes; map credential/config to 503 and unknown/malformed response to 503; only introspection `SESSION_INVALID` becomes 401. | Full requested upstream reason matrix and forwarding assertions. | PR patch addresses; not executed. |
| #14 | `services/tenant-service/validates/internal.validate.ts:5-10` | Medium | `feedback:write` is accepted by `CourseService` but rejected at the internal check validator. | Baseline validator allowlist vs `course.service.ts:31-60`. | Add the action to validator without changing course ACL. | Student/lecturer positive; hidden course/cross-tenant denied; missing `courseId` 400. | PR patch addresses; not executed. |
| #14 | `services/tenant-service/routes/internal.route.ts:1-31` | Medium | No no-course trusted context endpoint exists in baseline. | Existing internal route list. | Add service-authenticated context route with strict body validation and Auth identity. | Active/inactive tenant/member; forged headers/body; platform admin without membership. | PR patch addresses; not executed. |
| #14 | `services/tenant-service/middlewares/security.middleware.ts` (new context middleware) | Medium | Optional forwarded CSRF must not be mistaken for public mutation protection. | PR contract explicitly delegates Origin and mutation gate to Chat; Chat is excluded. | Keep `csrfVerified` explicit; require independent Chat gate in a separate task before Chat mutations rely on it. | Valid/missing/invalid/cross-session CSRF at Tenant; public Chat/gateway `NOT RUN` in this scope. | Scope boundary / downstream dependency. |
| #13/#14 | `services/auth-service/controllers/internal.controller.ts` and `services/tenant-service/helpers/auth.helper.ts` (changed/new lines) | Low | Review added public exports for required JSDoc and new status/path/message literals against repository constants convention. | `docs/development/coding-conventions.md` requires public exported APIs to have JSDoc and named constants for routes/status/error/message/business values; PR patches introduce/modify exported functions and use literal statuses/routes/messages. | Add only missing API docs and named constants for newly introduced behavior in whitelisted files; preserve wire values. | Build/typecheck plus same reason-code matrix; verify no wire contract change. | Must be checked and addressed in Cook if confirmed. |

No confirmed Critical/High defect was established by this read-only review. “High” above describes the existing 401 ambiguity that PR #14 is intended to close; the PR's fix is not yet verified by execution.

## 7. Constraints, risks, assumptions, unknowns

- **Risk:** dirty shared `Linh` worktree and many active worktrees. Mitigation: create no branches/worktrees until approval; then create a separate integration worktree and recheck paths and base.
- **Risk:** PR heads may move after this snapshot. Re-query `origin/Linh`, PR heads/bases, reviews and checks at Cook start; any change invalidates this plan's SHA-specific steps until updated.
- **Risk:** Auth-first order is a dependency, but both PRs are based on the same base. Use exact SHA cherry-picks in declared order, not branch merges that could import later commits.
- **Unknown:** no GitHub reviews/check runs are present as of this snapshot; local tests were not run.
- **Unknown:** isolated MongoDB replica-set integration runtime and gateway environment availability during Test.
- **Assumption:** proposed integration branch name `integrate/pr13-pr14-auth-tenant-20261119` and backup branch name `backup/Linh-before-pr13-pr14-20261119` are available at Cook start; recheck before creating.
- **Out of scope:** Chat runtime and gateway source; no production config/secrets, migration, database, or infrastructure changes.

## 8. Recommended next step

Use the accompanying `docs/plans/2026-11-19/pr13-pr14-safe-integration.md` as `Status: DRAFT`. Owner approval is required before COOK. Cook must revalidate the remote snapshot, protect the exact Linh SHA with a backup branch, use a separate worktree, cherry-pick the exact PR #13 then #14 commits, and stop if source SHAs/base or approved file scope differ.

## A. Git snapshot

| Item | Verified value |
| --- | --- |
| Repository | `https://github.com/doandinhlinh25/thanh-tam-tam-linh.git` |
| Local `Linh` HEAD | `9b7b9104799e0a6c60e1a9c33c7324cb0a021c26` |
| Remote `origin/Linh` HEAD | `9b7b9104799e0a6c60e1a9c33c7324cb0a021c26` (`git ls-remote`, read-only) |
| PR #13 base/head | `9b7b910…` / `cb37c9bb58576b9a182bbf355935f14c8715a30e` |
| PR #14 base/head | `9b7b910…` / `63490ba66c110181fc896d948e51aa3203dd591b` |
| Merge-base | `9b7b910…` confirmed by remote parent metadata; local compute unavailable until PR objects are fetched |
| Backup branch/SHA | Not created in Scout; proposed `backup/Linh-before-pr13-pr14-20261119` -> exact verified `9b7b910…` |
| Integration branch/SHA | Not created in Scout; proposed `integrate/pr13-pr14-auth-tenant-20261119` from exact verified `9b7b910…` |

## B. Findings

See the findings table in section 6. Findings are observations against the current baseline and PR patches, not post-integration review results.

## C. Integration diff

No integration diff exists. Expected source commits: PR #13 `cb37c9b` then PR #14 `63490ba`; exact file list is in section 4. No files were changed by Scout; the only planned artifacts are this report, the DRAFT plan and handoff.

## D. Test report

| Command | Environment | SHA | PASS | FAIL | SKIPPED | NOT RUN | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `npm run build` | Local worktree | `9b7b910…` | — | — | — | Yes | Scout is read-only; no test/build run. |
| `npm run typecheck` | Local worktree | `9b7b910…` | — | — | — | Yes | Same. |
| `npm test` | Local worktree | `9b7b910…` | — | — | — | Yes | Same. PR descriptions claim a combined 28-test pass; not independently verified. |
| `git diff --check` | Local worktree | `9b7b910…` | — | — | — | Yes | Deferred to Test stage on integration SHA. |
| GitHub CI/checks | GitHub PR heads | PR #13/#14 heads | — | — | — | No runs | API returned zero check runs and pending status with zero statuses for both heads. |

## E. Architecture check

Auth owns authentication/session; Tenant owns tenant membership and course ACL; Tenant calls Auth via internal API using service credentials; neither changed service reads another service's database. The proposed context preserves active membership checks and existing course ACL; browser identity headers remain untrusted. CSRF verification in Tenant is a signal; Chat must still validate Origin and gate mutations. Kong config is default-deny in architecture; no internal route is present in the inspected static config, but gateway E2E is not run. The 41-page architecture PDF was text-extracted and relevant sections checked; its TO-BE statements remain proposals.

## F. Decision

**`BLOCKED`** — integration and test evidence are intentionally pending owner approval of the DRAFT plan. PR reviews and CI are absent; no branch, backup or worktree has been created.
