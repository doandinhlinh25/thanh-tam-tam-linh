# Plan: PR15/17/18 target-specific forward-port candidates

- Task ID: `2026-12-11-g03-b04-pr-forward-port` (`G03-B04-PR-FORWARD-PORT`)
- Status: `DRAFT`
- Inputs: `docs/reports/2026-12-11/2026-12-11-g03-b04-pr-forward-port-scout.md`; `docs/reports/2026-12-11/2026-12-11-g03-b04-pr-forward-port-brainstorm.md`; `docs/handoffs/2026-12-11-g03-b04-pr-forward-port.md`
- Baseline: `Linh` at `c902d28b68252f1c4b77e2f508df9759bb22a3f8` (also verified as current remote Linh during Scout)

## 1. Objective and background

Identify and, only after later approval, selectively forward-port PR15, PR17 and PR18 functionality that is absent from Linh. PRs merged to main are not presumed integrated into Linh. `main` currently points to `a5002d234f6655d39a2832fe1c40eac4e713825f`; this plan does not synchronize all of main.

## 2. Scope and non-goals

**In scope for this draft:** three independent port candidates, exact source/test/contracts allowlists below, per-PR conflict handling, target verification, independent review, push/PR gates and later cleanup assessment.

**Not authorized / out of scope:** merge all main; merge `integrate/pr18-20261203`; modify source now; edit a PR; create a PR; cherry-pick now; commit, push, deploy or migrate production data. Do not carry unrelated documentation, CI, or commits from the mixed branch by default. PR15 stays fixture-only.

## 3. Current-state findings

- Remote Linh remains at requested baseline SHA; current remote main is newer. Local direct `git ls-remote` was network-blocked; refs were checked with GitHub API.
- PR merge commits for #15/#17/#18 are not ancestors of Linh. The target has an existing student workspace but lacks PR15's course-chat scenario adapter and related UX behavior.
- PR17 Auth feature files (MFA, session management, profile/email change, login history, feature contract) are absent from Linh. Existing Auth files are adjacent conflict surfaces.
- PR18 Actor Delegation contract/services/Document adapter are absent from Linh. Existing Tenant course authorization and Document upload authorization are integration surfaces.
- `integrate/pr18-20261203` is at `cefa1d03abe69d6a7240732ad55188a8fc11a2b2`; 14 commits and 102 changed files relative to Linh. It contains PR15/17/18 and unrelated/shared material; explicitly exclude it as a unit.
- GitHub descriptions record PR15 test results and PR18 local tests; no retrievable exact-head CI runs were returned for PR15/PR18. PR17 has exact-head successful CI run `46235409890`. GitHub review submissions/inline threads were empty for all three; PR17's discussion comments describe requested but pending human review at the time.
- Checkout has extensive pre-existing dirty/untracked work. Preserve it. Do not run tests during this planning task.

## 4. Proposed design

Use three separate forward-port scopes. For each, inspect the original PR head and apply only its allowlisted product/test/contracts files to the then-current Linh target, reconciling existing Linh code manually. Do not use a broad merge or cherry-pick a merge commit. Keep source changes independently reviewable and testable.

Proposed order: (1) PR15 frontend UX; (2) PR17 Auth features after target Auth review; (3) PR18 Actor Delegation after PR17 reconciliation because Auth files overlap. PR18 does not claim functional dependence on PR17; this order manages shared Auth conflict risk only. Target classifications remain PR15 `NEEDS_RECONCILIATION`, PR17 `NEEDS_REVIEW`, PR18 `NEEDS_REVIEW` until checks/reviews change them.

## 5. Files and components affected

The following are exact **candidate allowlists from GitHub's changed-file API**. They are proposed future port scopes, not files changed by this task. PR documentation/report/handoff files from source PRs are excluded unless a future owner justifies a specific operational requirement.

### PR15 — `Thanh-xyz`; head `b32b2eaa4c21952d9244de9217dac24bb9e35870`; merge `5c07ecf5ac096b6263e70ef597f1c6db91801435`

Feature is a fixture-backed demo: answer/insufficient evidence/permission/dependency states, retry, course-scoped drafts/history, feedback, citation drawer, responsive/accessibility behavior. No live API/auth/retrieval.

Allowlist:

- `apps/web/e2e/demo.smoke.spec.ts`
- `apps/web/src/app/App.test.tsx`
- `apps/web/src/features/demo/adapters/chatScenarios.test.ts`
- `apps/web/src/features/demo/adapters/chatScenarios.ts`
- `apps/web/src/features/demo/adapters/demoData.ts`
- `apps/web/src/features/student/pages/StudentWorkspace.test.tsx`
- `apps/web/src/features/student/pages/StudentWorkspace.tsx`
- `apps/web/src/shared/domain/types.ts`
- `apps/web/src/shared/theme/styles.css`

Excluded source-PR docs: `docs/engineering/frontend-api-map.md`, `docs/handoffs/2026-11-20-frontend-demo-chat-ux.md`, `docs/plans/2026-11-20/frontend-demo-chat-ux.md`, `docs/reports/2026-11-20/2026-11-20-frontend-demo-chat-brainstorm.md`, `docs/reports/2026-11-20/2026-11-20-frontend-demo-chat-ux-cook-drawer-contrast.md`, `docs/reports/2026-11-20/2026-11-20-frontend-demo-chat-ux-cook-followup.md`, `docs/reports/2026-11-20/2026-11-20-frontend-demo-chat-ux-cook-test-fixes.md`, `docs/reports/2026-11-20/2026-11-20-frontend-demo-chat-ux-review.md`, `docs/reports/2026-11-20/2026-11-20-frontend-demo-chat-ux-test.md`.

### PR17 — `tamduyngn`; base `8aaceec1c4d4958e69536c622ad78dc58825ad29`; head `6ac48a11031344d6a64db53345b677ea75325325`; merge `1333189a2fc8b021e93198d9ea1e00b2ea4e4b34`

Feature groups: logout-all/session management, profile, verified email change, TOTP/recovery MFA, login history. Target review must evaluate existing Linh Auth behavior before porting overlapping methods.

Allowlist:

- `.github/workflows/auth-features.yml`
- `contracts/openapi/auth-account.v1.yaml`
- `package-lock.json`; `package.json`
- `services/auth-service/.env.example`; `services/auth-service/README.md`
- `services/auth-service/config/auth-reason.config.ts`; `services/auth-service/config/database.ts`
- `services/auth-service/configs/auth-feature.config.ts`
- `services/auth-service/controllers/admin/account-security.controller.ts`; `services/auth-service/controllers/admin/account.controller.ts`; `services/auth-service/controllers/internal.controller.ts`
- `services/auth-service/database/auth-models.md`; `services/auth-service/database/migrations/20261123-auth-account-features.mjs`
- `services/auth-service/dto/request/auth-features.request.ts`; `services/auth-service/dto/response/auth-features.response.ts`
- `services/auth-service/helpers/error.helper.ts`; `services/auth-service/helpers/mfa-crypto.helper.ts`; `services/auth-service/helpers/request-metadata.helper.ts`
- `services/auth-service/index.ts`; `services/auth-service/middlewares/security.middleware.ts`
- `services/auth-service/models/auth-audit.model.ts`; `services/auth-service/models/auth-challenge.model.ts`; `services/auth-service/models/auth-security.model.ts`; `services/auth-service/models/auth-session.model.ts`; `services/auth-service/models/email-change-token.model.ts`
- `services/auth-service/package.json`; `services/auth-service/repositories/auth-security.repository.ts`
- `services/auth-service/routes/admin/account.route.ts`
- `services/auth-service/services/account.service.ts`; `services/auth-service/services/auth.service.ts`; `services/auth-service/services/email-change.service.ts`; `services/auth-service/services/login-history.service.ts`; `services/auth-service/services/mfa.service.ts`; `services/auth-service/services/profile.service.ts`; `services/auth-service/services/session.service.ts`
- `services/auth-service/test/auth-features.test.ts`; `services/auth-service/test/security.integration.test.ts`
- `test/auth-features.integration.ts`; `test/platform.integration.ts`

Excluded source-PR docs: `docs/handoffs/2026-11-23-duy-tam-auth-features.md`, `docs/plans/2026-11-23/duy-tam-auth-features.md`, `docs/reports/2026-11-23/2026-11-23-duy-tam-auth-features-cook.md`, `docs/reports/2026-11-23/2026-11-23-duy-tam-auth-features-scout.md`, `docs/reports/2026-11-29/duy-tam-auth-pr16-split.md`.

### PR18 — `tamduyngn`; base `5da780ed2166ce1bf02c5a5ed40ede41be592991`; feature commit `e0d00653f7a11e820d85a4a9d411dd69b2914f57`; PR head is mixed merge `cefa1d03abe69d6a7240732ad55188a8fc11a2b2`; merge `784be6a7b701d3c407eb3de192a7fc9412c4bb2a`

Feature: Auth issues short-lived opaque scope-bound delegation; Tenant checks current course access using a service credential and no forwarded cookie; Document Java adapter checks authorization before/after candidate search. Contract, feature flags default off, rollout/security evidence included in allowlist. Do not port PR17 changes just because the PR18 head contains them.

Allowlist:

- `contracts/examples/actor-delegation.v1.json`; `contracts/openapi/actor-delegation.v1.yaml`
- `package.json`
- `services/auth-service/.env.example`; `services/auth-service/README.md`; `services/auth-service/app.ts`; `services/auth-service/config/database.ts`; `services/auth-service/configs/actor-delegation.config.ts`
- `services/auth-service/controllers/internal.controller.ts`; `services/auth-service/controllers/internal/actor-delegation.controller.ts`
- `services/auth-service/database/actor-delegation.dbml`; `services/auth-service/database/auth-models.md`
- `services/auth-service/dto/request/actor-delegation.request.ts`; `services/auth-service/exceptions/actor-delegation.exception.ts`; `services/auth-service/helpers/actor-delegation.helper.ts`; `services/auth-service/models/actor-delegation.model.ts`; `services/auth-service/routes/internal/actor-delegation.route.ts`; `services/auth-service/services/actor-delegation.service.ts`
- `services/document-service/.env.example`; `services/document-service/README.md`; `services/document-service/src/main/java/com/linh/document/services/authorization/AuthorizedActor.java`; `services/document-service/src/main/java/com/linh/document/services/authorization/IDelegatedCourseAuthorizationGateway.java`; `services/document-service/src/main/java/com/linh/document/services/authorization/impl/HttpDelegatedCourseAuthorizationGatewayImpl.java`; `services/document-service/src/main/resources/application.properties`; `services/document-service/src/test/java/com/linh/document/services/authorization/impl/HttpDelegatedCourseAuthorizationGatewayImplTest.java`
- `services/tenant-service/.env.example`; `services/tenant-service/README.md`; `services/tenant-service/configs/actor-delegation.config.ts`; `services/tenant-service/controllers/internal/actor-delegation.controller.ts`; `services/tenant-service/dto/request/actor-delegation.request.ts`; `services/tenant-service/exceptions/actor-delegation.exception.ts`; `services/tenant-service/helpers/actor-delegation.helper.ts`; `services/tenant-service/index.ts`; `services/tenant-service/routes/internal/actor-delegation.route.ts`; `services/tenant-service/services/actor-delegation.service.ts`
- `test/actor-delegation.integration.ts`

Excluded source-PR docs: `docs/architecture/actor-delegation-v1.md`, `docs/handoffs/2026-11-29-duy-tam-actor-delegation.md`, `docs/plans/2026-11-29/duy-tam-actor-delegation.md`, `docs/reports/2026-11-29/duy-tam-actor-delegation-cook.md`.

## 6. Ordered implementation tasks

No task in this section is authorized to start until this plan is approved, owner/resource prerequisites are resolved, and Cook is separately selected.

| ID | Task | Files | Verify with | Expected | Depends on |
|---|---|---|---|---|---|
| T0 | Recheck live Linh SHA, dirty status, ownership, allowlist and existing resource options; name target owner/reviewer. Stop if baseline moved or safe isolated work is unavailable. | None | Read-only Git/GitHub checks | Exact new baseline and safe working approach recorded; no user work disturbed | Plan approval |
| T1 | Reconcile PR15 behavior with current Linh student workspace; port only PR15 allowlist. Owner: G03 Coordinator to assign; author/feature owner: `Thanh-xyz`. | PR15 allowlist above | `npm run typecheck`; `npm test -- --run`; `npm run build`; `npm run test:e2e` from `apps/web/` | Tests pass on Linh; no live API/auth implied; expected chat, course isolation, retry, feedback, citation and responsive/a11y behavior verified | T0 |
| T2 | Review and selectively port PR17 Auth feature groups; reconcile overlapping Linh Auth source, contracts, migration and CI. Owner: coordinator to assign; author: `tamduyngn`. | PR17 allowlist above | Root `npm run build`; `npm run typecheck`; `npm test`; inspect migration/index compatibility and exact-head CI | Existing Auth contracts preserved; session/MFA/profile/email/history tests pass; no unrelated service scope | T0; independent review of target reconciliation before merge into candidate |
| T3 | Review and selectively port PR18 Actor Delegation without PR17/other mixed-branch commits; reconcile Auth, Tenant CourseService and Document authorization/upload seam. Owner: coordinator to assign; author: `tamduyngn`. | PR18 allowlist above | Root `npm run build`; `npm run typecheck`; `npm test`; `./mvnw test` from `services/document-service/`; inspect generated/validated OpenAPI and example | Node and Java checks pass; delegation is feature-flagged/default-off; exact PR18 behavior is isolated | T0; T2 target Auth reconciliation to avoid overlapping edits (not a functional dependency) |
| T4 | Independent review each candidate separately against its allowlist, tests, security/compatibility risks and target diff. Reviewer must not be the implementation owner. | Candidate diffs only | Review report per PR; verify no unallowlisted diff | `APPROVE` per candidate or explicit revision; no hidden mixed scope | T1/T2/T3 individually and their checks |
| T5 | Present verified candidate(s), tests and review to G03 Coordinator. Obtain explicit authorization before any push or PR. | Candidate diff/report only | Human gate; no command until approval | Push/PR only for specifically approved PR scope and target SHA | T4 |

## 7. Dependencies and prerequisites

- Assign one target owner and one independent reviewer per PR before Cook. PR authorship is not target-owner assignment.
- PR15 has no backend dependency by design. Confirm product priority because it is demo-only.
- PR17 and PR18 overlap Auth source; PR18 also needs Tenant's current live course policy and Document's authorization integration point. Keep this as a sequencing/conflict dependency, not an asserted PR18 feature dependency on PR17.
- PR18 runtime requires operator-supplied flags/URLs/credentials/TLS/network/timeouts per its description. Never commit secret values. Production rollout/migration is not included.
- Existing workspace is dirty. No centralized approved resource root is configured in the instructions. Do not create a worktree/backup/test-data/temp resource until a configured approved location exists and inventory checks are complete. Reuse of the mixed branch or another task's worktree is not authorized.
- Relevant specialist workflows for later Cook: `frontend-ui-engineering` and `frontend-testing` for PR15; Node service conventions in `docs/development/coding-conventions.md` for PR17/18; Java service conventions and security review for PR18. Reopen each skill/convention then.

## 8. Testing and verification strategy

No checks were executed during this planning-only task. These are future checks against the candidate on Linh, not imported PR evidence.

| Acceptance criterion | Check | Level |
|---|---|---|
| AC1 PR15 UX and regressions work in Linh | `apps/web`: `npm run typecheck`, `npm test -- --run`, `npm run build`, `npm run test:e2e`; inspect mobile/keyboard/modal/citation/course-switch behavior | unit/component/build/E2E |
| AC2 PR17 security/account lifecycle behavior works against Linh's Auth | Root `npm run build`, `npm run typecheck`, `npm test`; exact-head CI; review tests for logout-all, session invalidation, profile, verified email, MFA/recovery, login history, migration | unit/integration/CI |
| AC3 PR18 authorization behavior fails closed and preserves current live policy | Root `npm run build`, `npm run typecheck`, `npm test`; Document `./mvnw test`; actor-delegation integration and adapter tests | unit/integration |
| AC4 PR18 prevents actor/scope/audience spoofing, wrong credentials, cookie forwarding, expiry/revocation bypass, cross-tenant/course access, dependency fail-open and redirect/body/timeout bypass | Explicit security regression assertions in `test/actor-delegation.integration.ts` and Java adapter tests; independent review | integration/security review |
| AC5 no unrelated or mixed-branch changes | Diff/name-status against fresh Linh base equals that PR's approved allowlist; `git diff --check`; inspect staged/unstaged/untracked before any commit request | manual/source control |
| AC6 every accepted candidate independently reviewed | Reviewer report names exact candidate SHA, findings and decision | review |

Inherited `npm audit` advisories from PR17 remain separately tracked; do not claim audit-clean or expand to dependency upgrades under this task.

## 9. Risks and mitigations

- **Mixed scope:** broad merge imports unrelated work. Mitigate with three independent path allowlists and diff gate.
- **Auth conflicts:** target Linh has evolved independently. Reconcile behavior and contracts; no blind overwrite or whole-file replacement without review.
- **Security regression (#17/#18):** session/MFA/migration and delegation cross-service checks are sensitive. Require security-specific regression cases and independent review before any external write.
- **Stale baseline:** remote main advanced, target currently confirmed but may move. Recheck target at T0 and stop/replan on change.
- **Unverified CI:** PR15/18 exact-head workflows were not retrieved; test locally/on target and obtain CI evidence on exact candidate SHA.
- **Dirty workspace/resource policy:** preserve all existing work; no destructive cleanup. Approved isolated work area/root is prerequisite before creating any new resource.
- **External action:** plan approval/test/review do not authorize push/PR. T5 is a separate explicit gate.

## 10. Acceptance criteria

- [ ] AC1: PR15 candidate contains only its allowlist and meets the Linh-specific frontend checks.
- [ ] AC2: PR17 candidate contains only its allowlist, preserves Linh Auth behavior, and passes root checks plus exact candidate CI.
- [ ] AC3: PR18 candidate contains only its allowlist, passes Node and Java checks, and remains disabled by default pending operator configuration.
- [ ] AC4: Actor delegation security regressions listed in section 8 pass with no cookie forwarding or fail-open authorization.
- [ ] AC5: Each PR's diff is isolated and contains no unrelated changes from main or `integrate/pr18-20261203`.
- [ ] AC6: Each candidate has independent `APPROVE` review and G03 Coordinator accepts the handoff.
- [ ] AC7: Any push/PR is separately authorized; cleanup assessment is recorded and no resource is deleted without specific approval.

## 11. Rollback or recovery

Before implementation, preserve dirty/untracked user files and recheck the chosen isolated location. Keep each candidate separate so a failed PR-specific check can be discarded/revised without affecting another candidate. Do not reset, clean, stash, switch, delete or alter metadata for the current shared workspace or other task worktrees. For any later published change, rollback plan must be reviewed per feature and must not bypass migration/MFA rollout safety; production rollback is out of scope.

## 12. Completion checklist

- [ ] All tasks done or explicitly deferred with approval
- [ ] Acceptance criteria verified by `$test` with evidence
- [ ] `$review` decision recorded independently for each candidate
- [ ] Docs/config examples/contracts updated only when justified by the candidate scope
- [ ] Handoff updated
- [ ] Push/PR separately authorized, or no external write requested
- [ ] CLEANUP assessment complete; no destructive operation without specific approval
