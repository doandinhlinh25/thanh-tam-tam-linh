# Plan: Safe integration of PR #13 Auth and PR #14 Tenant

- Task ID: `2026-11-19-pr13-pr14-safe-integration`
- Status: `DRAFT`
- Inputs: `docs/reports/2026-11-19/2026-11-19-pr13-pr14-safe-integration-scout.md`; `AGENTS.md`; `docs/workflow/README.md`; `docs/development/coding-conventions.md`; `docs/architecture/service-boundaries.md`; `docs/architecture/kong-opa-authorization.md`; `docs/architecture/document.pdf`; PR #13/#14 GitHub API snapshot on 2026-11-19.
- Baseline: `Linh` at `9b7b9104799e0a6c60e1a9c33c7324cb0a021c26` (local and remote verified at Scout; revalidate before Cook).

## 1. Objective and background

Integrate only the current, approved PR #13 and PR #14 changes on a separate branch based on the latest verified `Linh`. Keep Auth and Tenant contracts compatible, classify invalid user sessions separately from service/dependency failures, preserve tenant membership/course ACL/CSRF behavior, and leave `Linh` and other worktrees untouched until a separately approved merge gate.

This plan is DRAFT. No integration is authorized by this document until the project owner approves it. Even after plan approval, do not merge or push without separate explicit approval.

## 2. Scope and non-goals

### Proposed file whitelist (must be approved as written)

**PR #13:**

- `services/auth-service/config/auth-reason.config.ts`
- `services/auth-service/controllers/internal.controller.ts`
- `services/auth-service/middlewares/security.middleware.ts`

**PR #14:**

- `contracts/openapi/tenant-authorization.v1.yaml`
- `docs/plans/2026-11-17/chat-tenant-auth-contract.md`
- `docs/reports/2026-11-17/2026-11-17-chat-tenant-auth-contract.md`
- `services/tenant-service/CHAT-AUTHORIZATION.md`
- `services/tenant-service/config/auth-reason.config.ts`
- `services/tenant-service/controllers/internal.controller.ts`
- `services/tenant-service/helpers/auth.helper.ts`
- `services/tenant-service/helpers/error.helper.ts`
- `services/tenant-service/middlewares/security.middleware.ts`
- `services/tenant-service/routes/internal.route.ts`
- `services/tenant-service/services/authorization.service.ts`
- `services/tenant-service/validates/internal.validate.ts`
- `test/platform.integration.ts`

The PR's historical plan/report paths are included explicitly because they are part of the PR diff; the owner may remove them from scope before approval if only implementation docs are desired. No other paths may be changed without an amended, approved plan.

### Non-goals

- No `services/chat-service/**`, `services/document-service/**`, `apps/web/**`, `infrastructure/gateway/**`, P06/P08, or unrelated service changes.
- No login/logout/JWT signing redesign, schema migration, secret/config production change, Docker/volume/database operation, deploy, PR merge, push, or branch history rewrite.
- No claims that Chat Origin/CSRF runtime enforcement or gateway reachability is secured by these two PRs.

## 3. Current-state findings

- Local `Linh` and remote `origin/Linh` were both verified at `9b7b9104799e0a6c60e1a9c33c7324cb0a021c26`. The shared worktree has tracked/untracked changes; multiple worktrees are active. Do not clean/stash/move any of them.
- PR #13 is open, one commit, head `cb37c9bb58576b9a182bbf355935f14c8715a30e`, direct parent/base `9b7b910…`, 3 changed files. PR #14 is open, one commit, head `63490ba66c110181fc896d948e51aa3203dd591b`, direct parent/base `9b7b910…`, 13 changed files. Both heads were verified via remote API/`ls-remote` during Scout. Refresh all SHAs before Cook.
- Neither PR has submitted reviews or CI checks at observation time. GitHub reported clean/mergeable metadata, which is not a test/review result.
- Current Tenant `AuthClient` maps all upstream 401s to session failure; the PR adds strict reason-based mapping to 401 `SESSION_INVALID` or 503 dependency/protocol failures.
- Current Tenant validator omits `feedback:write` although the existing `CourseService` supports it; PR adds it without changing ACL implementation.
- Current Tenant has no no-course trusted context endpoint; PR adds one that resolves Auth identity then active Tenant membership.
- Auth introspection's known `ServiceError(401)` paths are session/token failures; its service credential middleware runs before controller. Keep a review gate around the broad status-based catch so future non-session 401s cannot be mislabeled.
- Architecture docs and the 41-page PDF support Auth/Tenant ownership, database-per-service, no trusted client identity headers, internal service authorization and default-deny. The PDF's target design is not evidence of deployed behavior.

## 4. Proposed design

1. At Cook start, repeat remote/local snapshot, working tree and worktree checks. Stop if `Linh` changed from the approved baseline; update Scout/plan and obtain approval before proceeding.
2. Create a backup branch pointing exactly to the freshly verified `Linh` HEAD. Record its full SHA. Create the named integration branch at the same SHA and an isolated worktree at `.worktrees/integrate-pr13-pr14-auth-tenant-20261119`; verify clean status and that the target path/branch do not already exist.
3. Fetch/verify exact PR head objects without merging PR branches. Confirm PR heads still equal the approved SHAs and each has the approved baseline as parent.
4. Cherry-pick PR #13 `cb37c9bb58576b9a182bbf355935f14c8715a30e` first. Inspect commit and diff against the whitelist; record resulting SHA and check no unrelated file.
5. Cherry-pick PR #14 `63490ba66c110181fc896d948e51aa3203dd591b` second. Inspect commit and diff; record resulting SHA and check no unrelated file.
6. Make only minimal fixes inside approved whitelist when a defect is reproduced and the regression test is added. Apply repository conventions to changed public exports (JSDoc) and newly introduced route/status/error/message/business literals (named constants) without changing wire values. Any out-of-scope finding becomes a blocker and separate proposal.

**Why cherry-pick:** each PR is currently a single commit directly based on the same verified baseline. Cherry-picking the two exact SHAs in dependency order creates only the selected commits, avoids importing other branch history, avoids an unnecessary merge commit, and makes the two-step review/diff auditable. If either PR gains commits or changes base before Cook, stop and re-scout; do not cherry-pick this stale plan.

## 5. Files and components affected

| Path | Change | Task |
| --- | --- | --- |
| `services/auth-service/config/auth-reason.config.ts` | Add stable Auth reason codes | T2 |
| `services/auth-service/controllers/internal.controller.ts` | Return `SESSION_INVALID` for session introspection failures | T2 |
| `services/auth-service/middlewares/security.middleware.ts` | Return `SERVICE_CREDENTIAL_INVALID` for incoming service credential failure | T2 |
| `services/tenant-service/config/auth-reason.config.ts` | Add stable Tenant reason codes | T3 |
| `services/tenant-service/helpers/auth.helper.ts` | Strict upstream Auth status/reason parsing; distinguish session and dependency failure | T3 |
| `services/tenant-service/helpers/error.helper.ts` | Preserve optional reason code in response envelope | T3 |
| `services/tenant-service/controllers/internal.controller.ts` | Add context response and reason-coded course denial | T3 |
| `services/tenant-service/middlewares/security.middleware.ts` | Reason-code incoming service auth; optional forwarded CSRF verification | T3 |
| `services/tenant-service/routes/internal.route.ts` | Add service-authenticated context route | T3 |
| `services/tenant-service/services/authorization.service.ts` | Check active tenant and membership in Tenant-owned models | T3 |
| `services/tenant-service/validates/internal.validate.ts` | Strict context body and `feedback:write` action | T3 |
| `contracts/openapi/tenant-authorization.v1.yaml` | Versioned internal Auth/Tenant context and course-check contract | T3 |
| `services/tenant-service/CHAT-AUTHORIZATION.md` | Document trust boundaries and Chat obligations | T3 |
| `test/platform.integration.ts` | Add Auth/Tenant security regressions and isolated upstream faults | T3 |
| `docs/plans/2026-11-17/chat-tenant-auth-contract.md` | PR historical scope record (owner may exclude) | T3 |
| `docs/reports/2026-11-17/2026-11-17-chat-tenant-auth-contract.md` | PR historical validation record (self-reported; owner may exclude) | T3 |

## 6. Ordered implementation tasks

| ID | Task | Files | Verify with | Expected | Depends on |
| --- | --- | --- | --- | --- | --- |
| T1 | Recheck local/remote `Linh`, both PR base/head/status/reviews/checks, branch availability, root and other worktree state. Create exact-SHA backup and integration branch plus isolated clean worktree. | Git metadata only | `git status --short --branch`; `git branch -vv`; `git worktree list`; `git ls-remote`; GitHub PR API; `git rev-parse` | Snapshot unchanged or plan reapproved; backup and integration refs point to verified Linh SHA; clean isolated worktree. | Owner approves plan |
| T2 | Fetch and cherry-pick exact Auth PR commit first; inspect auth reason mapping and diff. | 3 Auth paths in section 2 | `git show --stat`; `git diff <base>...HEAD -- <whitelist>`; focused Auth tests at T4 | Only approved Auth patch; service bearer failure is separate from invalid session; no auth flow/signing/secret change. | T1 |
| T3 | Fetch and cherry-pick exact Tenant PR commit second; inspect Tenant, contract, docs and platform test diff. | 13 Tenant/contract/doc/test paths in section 2 | `git show --stat`; `git diff <auth-sha>...HEAD -- <whitelist>`; contract parse and focused integration cases at T4 | Auth reason codes consumed correctly; membership/course/CSRF boundaries preserved; no Chat/gateway changes. | T2 |
| T4 | Reconcile only confirmed convention defects: public JSDoc and named constants for new literal statuses/routes/errors/messages/business values; preserve contract values. Add regression test for any behavior correction. | Whitelisted Auth/Tenant code paths only | Diff review against `docs/development/coding-conventions.md`; focused regression test for each behavior fix | New/changed public API documentation and constants comply; no wire behavior changes except approved bug fixes. | T3 |
| T5 | Run platform integration and the complete required security/regression matrix; run base quality commands on the resulting integration HEAD. | Existing approved tests only | `npm run build`; `npm run typecheck`; `npm test`; `git diff --check`; isolated MongoDB replica-set `npm run test:platform` if environment supports it | All available required checks pass on the exact recorded integration SHA; unsupported environment cases explicitly `NOT RUN` and block relevant acceptance. | T4 |
| T6 | Prepare evidence and handoff for independent reviewer; do not self-approve review gate. | Report/handoff only | Confirm diff, ancestry, status and evidence are reproducible from recorded SHA | Reviewer can inspect exact final diff and test evidence; no merge/push. | T5 |

No parallel implementation is planned because the changes are small, dependent, and share security semantics/test coverage.

## 7. Dependencies and prerequisites

- Owner explicitly approves this plan and exact whitelist before Cook.
- At Cook start, `Linh` and both PR heads/bases must be revalidated. If any ref moved, PR closed/merged, check/review state changed materially, or approved commit is not a direct child of approved base, stop and revise.
- GitHub access is required to fetch exact source commit objects. Do not use the SHA reference as proof if remote lookup fails.
- A clean, isolated worktree path and branch names must be verified unused. Preserve `.worktrees/` and all existing worktrees.
- MongoDB replica-set support for platform integration tests may require local binary/cache/network; no real MongoDB/Redis/S3 data is to be touched.
- Independent reviewer availability is required after test. The implementing agent cannot satisfy that gate by self-review.

## 8. Testing and verification strategy

| Acceptance criterion | Check | Level (unit/integration/e2e/manual) |
| --- | --- | --- |
| Missing/expired/malformed/revoked session returns 401 `SESSION_INVALID` | Auth/Tenant platform integration assertions | Integration |
| Invalid incoming Chat/Tenant service bearer returns 401 `SERVICE_CREDENTIAL_INVALID` | Auth/Tenant reason-code integration assertions | Integration |
| Bad Tenant-to-Auth credential returns 503 `AUTH_SERVICE_CREDENTIAL_INVALID` | Wrong credential integration case | Integration |
| Auth unavailable returns 503 `AUTH_SERVICE_UNAVAILABLE` | Refused connection/upstream fault case | Integration |
| Malformed/unknown Auth response returns 503 `AUTH_RESPONSE_INVALID` | Invalid JSON/schema/unknown reason cases | Integration |
| Active tenant + active membership returns canonical trusted context; inactive/deleted tenant/member and cross-tenant deny | Context integration tests | Integration |
| Forged identity headers/body are ignored or rejected; platform admin without membership denied | Context integration tests | Integration |
| Valid forwarded session CSRF sets `csrfVerified: true`; missing is false; invalid/cross-session returns 403 | Context integration tests | Integration |
| `feedback:write` uses existing `CourseService` ACL; cross-tenant/hidden course denied; missing `courseId` is 400 | Authorization-check integration cases | Integration |
| Existing Auth login/logout/introspection, Origin and CSRF behavior remain valid | Existing Auth security tests + platform regression | Integration |
| Tenant membership, course ACL, quota, and existing internal service boundaries remain valid | Existing platform integration suite | Integration |
| Internal paths are not public through Kong | Static route/policy review; gateway E2E only if isolated environment exists | Manual/e2e; otherwise `NOT RUN` and no PASS claim |
| Only approved PR changes are present and no whitespace errors | Commit ancestry, `git diff --name-status`, `git diff --check` | Manual/static |
| Changed public exports have JSDoc and new route/status/error/message/business literals follow named-constant conventions | Diff review against `docs/development/coding-conventions.md` | Manual/static |
| Full Node workspace compiles/types and test suite passes | `npm run build`, `npm run typecheck`, `npm test` | Build/unit/integration |

Do not weaken or delete existing tests to make checks pass. Record command, environment, exact integration SHA, result and evidence. If the replica-set suite cannot run, mark it `NOT RUN`; do not treat PR body claims as a substitute.

## 9. Risks and mitigations

- **Dirty Linh and concurrent worktrees:** use a separate worktree; never reset/clean/stash; inspect before/after and do not write gateway/frontend paths.
- **Stale source refs:** revalidate all SHAs; stop/replan if refs differ.
- **Auth 401 overclassification:** scope reason mapping to introspection semantics; add/retain tests for service credential and session distinction; treat unexpected reason/status fail-closed as dependency response.
- **CSRF scope confusion:** Tenant reports verification; Chat still owns browser Origin and mutation enforcement. No claim of Chat completion.
- **Test isolation and teardown:** use only the test harness's temporary replica set and SMTP fixture; verify teardown; do not use shared or production data.
- **Contract drift:** parse/inspect the added OpenAPI contract and compare response status/reason codes with implementation and tests.
- **Scope creep:** Chat/gateway findings are documented as separate blockers/tasks; no edits outside whitelist.
- **No reviewer/CI evidence:** keep integration branch unmerged until independent review and explicit owner merge approval.

## 10. Acceptance criteria

- [ ] AC1: Backup branch and integration branch point initially to the freshly verified latest `Linh` SHA; worktree is isolated and clean.
- [ ] AC2: Only exact current PR #13 then PR #14 approved commits are integrated; commit ancestry and file list prove no unrelated history/files were imported.
- [ ] AC3: All session/service/dependency reason cases in the matrix return the expected status and reason code.
- [ ] AC4: Active membership, cross-tenant isolation, forged headers, course ACL, required `courseId`, feedback ACL, and CSRF cases pass.
- [ ] AC5: Existing Auth/Tenant regression tests, build, typecheck, full `npm test`, and `git diff --check` pass on the final recorded integration SHA, with unsupported checks marked `NOT RUN`.
- [ ] AC6: No modifications to Chat, Document, web, gateway, P06/P08, secrets, or production config.
- [ ] AC7: No Critical/High unresolved findings; independent reviewer decision is recorded separately.
- [ ] AC8: No merge/push until the owner separately approves merge after all gates; no push without separate push approval.

## 11. Rollback or recovery

- Before integration: if the snapshot is stale or a check fails, do not cherry-pick further; leave `Linh`, backup and existing worktrees untouched.
- During integration: keep the backup branch at the exact pre-integration SHA. If cherry-pick conflicts or a security gate fails, stop on the integration worktree and preserve it for review; do not force/reset or delete another user's work.
- If a local integration commit must be backed out, do so only on the isolated integration branch with an auditable revert after confirming the exact commit and obtaining owner direction. Never rewrite `Linh` or force-push.
- Preserve the backup branch and integration artifacts through handoff. Any worktree/branch cleanup requires separate authorization and a final check that no unique user work remains.
- If `Linh` advances, retain this integration branch as evidence, build a new reviewed integration from the new base only after revising/approving this plan, and rerun all required tests.

## 12. Completion checklist

- [ ] All approved tasks complete or explicitly deferred with owner approval
- [ ] Acceptance criteria verified by the Test stage with evidence
- [ ] Independent Review decision recorded (not self-review)
- [ ] Contract/docs and scope diff reviewed
- [ ] Backup branch/SHA and integration branch/SHA recorded
- [ ] Handoff updated with ancestry, test report, reviewer and merge-gate state
- [ ] Stop before merge; separate owner merge approval still required
