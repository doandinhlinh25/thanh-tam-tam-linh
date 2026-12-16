# Plan: P06 Test Recovery — GitHub-Hosted Execution

- Task ID: `P06-TEST-RECOVERY`
- Status: `DRAFT`
- Inputs: `docs/reports/2026-11-14/2026-11-14-p06-test-recovery-scout.md`, `docs/handoffs/2026-11-03-p06-gateway.md`, `docs/plans/2026-11-03/p06-gateway.md`, `docs/plans/2026-11-03/ci-platform.md`, `docs/handoffs/2026-11-03-ci-platform.md`, and CI-00 COOK/preflight reports.
- Baseline: local `Linh` at `27e11a8840e533ede0d276759fefa38e5c5ae336` (2026-11-14). Snapshot base remains P05 `3d9ace60300733a500e0c35016b1377706e2fcff`.

## 1. Objective and background

Run the approved P06 A01–A05 security regression tests on the exact local CI/P06 snapshot using GitHub-hosted runners, collect verifiable run evidence, then hand the tested snapshot to an independent reviewer. This plan does not authorize source or workflow changes, local/remote Git writes, PR creation, CI activation, repository setting changes, review approval, or merge.

P06 TEST R1/R2 did not execute LuaJIT or OPA tests because those runners were unavailable in the Windows AI environment and Docker/WSL were inaccessible. The already-created snapshot offers a reproducible route without using Docker Desktop. The snapshot was rechecked during this PLAN, but no runtime tests or GitHub workflow were run.

## 2. Scope and non-goals

### In scope

- Validate and, if owner-approved, reuse the existing two-commit snapshot.
- Validate GitHub Actions trigger/governance prerequisites.
- Execute only the existing Lua handler regression suite and OPA policy suite on the approved snapshot.
- Record run identity, hashes, job outcomes and logs; prepare separate gates for TEST, independent REVIEW and later integration into `Linh`.

### Non-goals

- No edits to Gateway source, tests, schema, policy, routes, Compose, README or `.github/workflows/ci.yml`.
- No change to P06 approved scope A01–A05. D01–D03 remain deferred.
- No Kong/OpenResty end-to-end test expansion in CI-00 Phase 1.
- No P05 file operations, no modification of the root working tree, and no handling of the preserved `REBASE_HEAD` marker.
- No branch/worktree creation, staging, commit, push, PR, GitHub Actions run, settings change, merge or deployment in this PLAN stage.

## 3. Current-state findings

### Git and snapshot evidence rechecked

Read-only Git commands in the root repository reported current local branch `Linh`, HEAD `27e11a8840e533ede0d276759fefa38e5c5ae336`, and a dirty working tree. The current HEAD is one documentation commit after P05: `27e11a8 docs: add multi AI prompt package`. Staged changes were not shown in `git status`; numerous existing modified and untracked paths belong to P05/P06/CI and other tasks and must remain untouched. `git ls-remote origin refs/heads/Linh` could not reach GitHub (HTTPS port 443 blocked in this execution environment), so live remote HEAD is **unverified now**; `origin/Linh` in local refs points to `27e11a8` but is not a substitute for a live query.

Snapshot ancestry and trees were read directly:

```text
3d9ace60300733a500e0c35016b1377706e2fcff  P05 snapshot base
└─ fddc9a36ba3a49f925245a3c9bd90c6f3b1508eb  CI snapshot
   └─ 271e0e716c820e69d263f0827de15670049f534a  P06 snapshot
```

`fddc9a3` has parent `3d9ace6`, tree `c6e9106d1467e2d590db880c543fc43d489f07c3`, and exactly one changed path: `.github/workflows/ci.yml` (blob `2e68fc14619f175a8f0552f58f313a77984a6671`). `271e0e7` has parent `fddc9a3`, tree `fdd3ece19ded1fdb14e1a423245f5efd550c6877`, and exactly four changed paths from the P06 approved plan. Both are ordinary single-parent commits. The dedicated snapshot worktree is clean at `271e0e7` when queried with its own per-command `safe.directory` allowance. No branch or worktree was created by this PLAN.

| Component | Commit | Files | Hash verified | Test relevance |
|---|---|---|---|---|
| CI Phase 1 | `fddc9a36ba3a49f925245a3c9bd90c6f3b1508eb` | `.github/workflows/ci.yml` | Git blob `2e68fc14619f175a8f0552f58f313a77984a6671`; tree `c6e9106d1467e2d590db880c543fc43d489f07c3` | Defines LuaJIT, OPA and fail-safe aggregator jobs |
| P06 A01–A05 | `271e0e716c820e69d263f0827de15670049f534a` | `infrastructure/gateway/README.md`; `infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua`; `infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua`; `infrastructure/gateway/opa/policies/authz_test.rego` | Blobs respectively `749d05dbda804ae09a85ded0f055e179a9e5af57`, `949d55890513cf2963e9f4bd2d8c6c1d9bf2f16d`, `8268cc98ed39e5b531e585e9eb16679c329c6bec`, `707f346cd7945adbac456abcdd6465ff63098f0b`; tree `fdd3ece19ded1fdb14e1a423245f5efd550c6877` | P06 handler and policy regression suites plus README scope |

The four P06 file blobs in the snapshot match the corresponding P06 content in the dirty root worktree as recorded in the SCOUT evidence. This plan does not recopy or stage those files. The snapshot is a child of P05 but is **not** an ancestor of current local `Linh` at `27e11a8`; direct GitHub `Linh` was not reachable for a fresh comparison. A PR would therefore need explicit merge-base and PR-diff verification against the then-current remote target; do not assume fast-forward or that its merge SHA equals its head SHA.

### Relevant security and execution facts

- The P06 snapshot handler routes OPA transport/timeout, non-2xx, serialization and decode failures to the configured unavailable status (default 503) independent of `fail_open`; the schema key remains. This is a source inspection finding, not executed proof.
- Handler tests call the production handler with stubs. They cover both `fail_open` values for timeout, connection failure, HTTP 400/500, modeled malformed JSON, missing decision, object allow/deny and boolean allow/deny, and check that the selected client identity headers are not passed into OPA with the default empty allowlist. They are handler-level tests, not Kong/OpenResty or authentication E2E.
- The repository OPA policy imports `rego.v1`, defaults to `allow:false` / 403 and contains no allow rule. The four Rego tests cover default deny, empty input, missing request fields and spoofed identity headers. No test has yet executed on this snapshot.
- Workflow in the snapshot is a `pull_request` workflow with `gateway-lua`, `gateway-opa`, and `ci-p06-security`; checkout is pinned to a full SHA, LuaJIT package and OPA binary have fixed version/checksum commands. Static workflow presence does not prove that GitHub will trigger it or that checks are enforced.
- P06 R1/R2 and SCOUT report no LuaJIT/OPA execution. Current local runner failure remains as recorded by SCOUT. GitHub Actions settings, runner availability/quota, PR creation permissions and required checks need fresh owner/read-only verification.
- P05 is already committed before this snapshot base. A historical P05 `GIT_INTEGRITY_REVIEW_REQUIRED` flag was recorded for frontend file state; the current P05 handoff records a later P05 test/review sequence, but that does not grant authority to touch those files. This plan’s exact snapshot paths exclude P05. Preserve the root tree and all worktrees.

## 4. Proposed design

Reuse the existing clean snapshot worktree and its two exact commits if the owner separately authorizes transfer and remote execution. Do not rebuild or cherry-pick the snapshot by default. Before any future write, revalidate full commit IDs, ancestry, tree/blob IDs, snapshot cleanliness, target remote HEAD and exact PR diff. Any mismatch stops the procedure and returns to owner review; no automatic history rewrite is allowed.

The approved Phase 1 workflow uses `pull_request` and GitHub-hosted Ubuntu. The intended test PR must include both workflow and P06 commits in its head. Before relying on it, confirm from GitHub that a run was created for the intended PR. Record both `github.event.pull_request.head.sha` / PR head SHA and the workflow run SHA (`GITHUB_SHA` may identify the PR merge ref), plus target/base SHA. A green summary without job conclusions and code identity is insufficient. Workflow trigger behavior and Actions policy are external gates; if no run starts, stop and ask the CI-00 owner to assess bootstrap separately. Do not modify trigger or workflow under this P06 plan.

The test phase executes the current workflow commands only:

- LuaJIT: use the already-reviewed Ubuntu Noble package pin and integrity check in the snapshot workflow; verify the reported version; run `luajit infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua`; preserve complete output and exit code.
- OPA: use the workflow’s fixed OPA v1.22.0 official Linux amd64 asset and SHA-256 check; capture `opa version`; run `opa test infrastructure/gateway/opa/policies -v`; preserve output and exit code.
- Aggregator: accept only exact `success` from both required jobs. Failure, cancelled, skipped, missing result, untriggered workflow or absent run is not PASS.

If runtime findings reveal a code/test defect, stop TEST and request a separately approved COOK scope from the correct owner. CI workflow changes belong to CI-00; P06 source/test changes belong to P06. P08 E2E, external OPA bundles, authentication integration and allow rules are outside this recovery plan.

## 5. Files and components affected

This PLAN stage writes only the two P06 task artifacts below. Future TEST is read/execute-only against the exact snapshot. Source/workflow files are listed as test inputs and are not authorized for modification.

| Path | Change | Task |
|---|---|---|
| `docs/plans/2026-11-14/p06-test-recovery.md` | New DRAFT recovery plan | PLAN |
| `docs/handoffs/2026-11-03-p06-gateway.md` | Append this PLAN stage and gates | PLAN |
| `.github/workflows/ci.yml` in snapshot | Read-only test input; no edit authorized | T1/T3 |
| `infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua` in snapshot | Execute only | T3 |
| `infrastructure/gateway/opa/policies/authz_test.rego` in snapshot | Execute only | T3 |
| `infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua`, `infrastructure/gateway/opa/policies/authz.rego`, schema/routes/Compose | Read-only audit inputs | T1/T3/T4 |

Any other changed path requires separate scope approval. P05 files and the root dirty worktree are explicitly excluded.

## 6. Ordered implementation tasks

All tasks below are proposed for separately authorized stages, not actions in this PLAN. The sequence is serial because snapshot identity and remote authorization are prerequisites for every later step.

| ID | Task | Files | Verify with | Expected | Depends on |
|---|---|---|---|---|---|
| T1 | Revalidate and freeze evidence for existing two-commit snapshot; no recopy by default | Snapshot Git objects/worktree; read-only | In authorized environment: `git show -s --format='%H %P %T'` for both commits; `git diff-tree --no-commit-id --name-status -r <commit>`; `git ls-tree -r <P06-SHA>`; snapshot `git status --short --branch`; compare target refs and approved whitelist | Full ancestry is P05 → CI → P06; exact one plus four paths; blobs match approved report; worktree clean; remote and target base freshly identified | Owner approves snapshot reuse; GitHub network works |
| T2 | Verify PR trigger and repository governance; no settings edits | GitHub UI/API read-only; workflow snapshot | Inspect Actions run/PR eligibility, Actions policy, hosted runner, quota, PR permissions and target rules; record evidence and timestamp | Owner confirms an allowed path to run `pull_request`; unknown settings remain explicit blockers | T1; owner/admin access |
| T3 | Publish/submit the exact snapshot through separately approved CI-00 remote procedure and execute tests | Existing `.github/workflows/ci.yml` plus exact four P06 files; no edits | GitHub Actions run tied to PR/head SHA; inspect run URL/ID, head/base/merge SHA, workflow blob, every job; test logs and exit codes | Lua and OPA jobs each actually run and succeed; aggregator succeeds; no security job skipped; no unapproved file in PR | T1/T2 plus separate approvals for branch/remote/PR/run; CI-00 owner and project owner |
| T4 | Independent P06 security review | Snapshot diff and T3 evidence, read-only | Reviewer checks A01–A05 against approved plan; validates tests/workflow/snapshot provenance; checks outstanding D01–D03 remain untouched | Independent reviewer records `APPROVE` or requests changes; test pass is not review approval | T3 complete; reviewer independent of implementation |
| T5 | Prepare owner-authorized integration into current `Linh`; no force/history rewrite | Proposed exact P06 and, if separately approved, CI commit(s) | Fresh remote `ls-remote`; `git merge-base`; exact target-to-proposal diff/path list; check merge result and run post-combination regression suite | Owner approves exact commit set and target; no P05/unrelated paths; tests run on resulting integration SHA | T4 APPROVE; fresh remote state; separate integration/merge approval |

Parallelism: none. All future tasks share the same snapshot identity and P06/CI evidence; parallel remote mutations would make provenance harder to audit.

## 7. Dependencies and prerequisites

1. Project owner approves this DRAFT plan and explicitly authorizes snapshot reuse.
2. CI-00 owner confirms the existing workflow is the approved Phase 1 workflow and owns any workflow/bootstrap changes.
3. A permitted GitHub session can read current refs/settings and view PR Actions runs. Current `git ls-remote` from this AI session failed due blocked HTTPS; do not use local tracking refs as live proof.
4. Owner/admin verifies repository Actions enablement/policy, hosted runner availability/quota, same-repository PR permissions, and target branch restrictions. Prior reports marked these items `OWNER_VERIFICATION_REQUIRED`.
5. Separate explicit authorization is required for creating any branch/worktree (if later unavoidable), creating commits, pushing the snapshot, opening a PR, triggering a run, changing repository settings, retrying after failure, review, and merge. Authorization for one does not imply another.
6. LuaJIT and OPA runtime pins remain tied to the existing workflow: LuaJIT `2.1.0+git20231223.c525bcb+dfsg-1ubuntu0.1` from the Ubuntu Noble package with its workflow SHA-256 check; OPA `v1.22.0` official Linux amd64 static release with its workflow SHA-256 check. These are configured pins, not proof the packages download or tests pass.
7. No secrets, production credentials, production data, Docker engine, Kong service or OPA server are needed for the two unit/policy suites.
8. CI-00 owns `.github/workflows/ci.yml`; P06 owns its four approved files; project owner controls remote publication, repository settings and integration. If workflow changes are needed, pause and request a CI-00 task/approval.

## 8. Testing and verification strategy

| Acceptance criterion | Check | Level (unit/integration/e2e/manual) |
|---|---|---|
| Snapshot ancestry is exactly P05 → CI → P06 and IDs are full/unchanged | `git show -s --format='%H %P %T' <sha>` for both commits; `git rev-list --parents -n 3 <P06-SHA>`; `git merge-base --is-ancestor <P05-SHA> <P06-SHA>` | Git provenance/manual |
| CI and P06 file scopes match their approved lists | `git diff-tree --no-commit-id --name-status -r <CI-SHA>` and same for P06; `git diff-tree` must show only the approved files | Scope/manual |
| Blob IDs and workflow content are the approved snapshot | `git ls-tree -r <P06-SHA>`; compare five path blob IDs to the recorded values in section 3; workflow SHA-256 captured for run provenance | Integrity/manual |
| Snapshot worktree is clean and root unrelated work remains untouched | `git -C <snapshot-path> status --short --branch`; pre/post root `git status --short`; no reset/checkout/stage/copy in this plan | Git safety/manual |
| GitHub run used the intended code and workflow | PR head SHA equals approved P06 commit (or documented snapshot head); record target/base SHA, run SHA/merge SHA, workflow path/blob, run URL/ID and timestamp | CI provenance/manual |
| Fail-closed handler regressions execute for both `fail_open` values | `luajit infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua`; output must show suite completion; exit 0; logs demonstrate failure status for timeout, refused connection, HTTP 400/500, malformed JSON, serialization failure and both config values | Unit/security |
| Decision compatibility assertions execute | Same Lua suite; inspect coverage/output for missing decision, object allow/deny and boolean true/false; no policy allow inference | Unit |
| OPA default-deny regressions execute under pinned OPA | `opa version`; `opa test infrastructure/gateway/opa/policies -v`; exit 0 with named tests including empty/missing/spoofed identity input | Unit/security |
| Required aggregator cannot false-pass | Review workflow `needs`/`if: always()` and result check; examine actual job conclusions; Lua/OPA both `success` and aggregator `success`; if either missing/skipped/cancelled/failure, do not accept run | Workflow/manual |
| No skipped security jobs or scope creep | GitHub run job graph plus PR changed-file list; require both security jobs executed, no `continue-on-error`, no P05 or unrelated paths | CI/scope |
| Review is independent and merge is separately approved | Reviewer records decision; then owner approves exact merge set after fresh target comparison | Manual/security review |

The existing workflow runs only handler-level Lua tests and OPA policy tests; these do not prove live Kong routing, Docker network behavior, external OPA bundle compatibility, trusted authentication, or production readiness. P06 TEST PASS is limited to the specified regression contract. Any additional E2E request needs separate scope approval.

### Required evidence bundle

- GitHub run ID and URL; repository, PR number, event name and UTC start time.
- Full PR head SHA, base SHA, workflow run SHA/merge SHA, and exact run ref.
- Full CI and P06 commit IDs, trees and five relevant blob IDs; workflow file hash.
- `gateway-lua`, `gateway-opa`, and `ci-p06-security` conclusions, not just overall check status.
- Runtime versions, checksum verification outputs, exact test commands, full relevant logs, and exit codes.
- Changed-file list and post-run snapshot identity check.
- Note that Actions evidence applies to that exact run SHA only.

## 9. Risks and mitigations

| ID | Risk | Mitigation / stop condition |
|---|---|---|
| R1 | Remote `Linh` advanced since SCOUT; present local HEAD is `27e11a8`, but live remote cannot currently be queried | Re-read live remote immediately before any publication; compare merge base and PR diff. Stop on mismatch; do not fetch/rebase/reset automatically. |
| R2 | Workflow trigger or Actions policy prevents run | Owner/admin verifies Actions policy and confirms run appeared on the intended PR. No test PASS without a real run. CI-00 owner handles any bootstrap redesign under separate approval. |
| R3 | Workflow PR run checks a generated merge ref rather than only the head commit | Record head, base and merge/run SHA; verify merge ref contains both snapshot commits and exact approved tree. Report both SHAs. |
| R4 | Runner package or release asset/checksum is unavailable or pin drifts | Use only exact versions and integrity checks already present in the approved workflow; stop on install/checksum failure; no floating fallback or tool download outside the workflow. |
| R5 | Handler tests use stubs and can miss Kong/OpenResty/runtime integration defects | Label results handler-level; do not claim E2E. Track live integration as separate, owner-approved follow-up if required. |
| R6 | OPA policy has no allow rule, so protected routes remain deny-all | State this limitation; this test task must not add allow behavior. Authorization functionality and identity integration remain outside scope. |
| R7 | Existing OPA Compose tag is mutable `latest` | CI uses a fixed binary release; do not alter Compose here. Track image pinning under separately approved infrastructure scope if needed. |
| R8 | Root tree contains other task work and a preserved stale-rebase marker | Never stage whole tree or touch P05/worktrees/metadata. Use exact existing snapshot; record before/after state in any future authorized action. |
| R9 | A green aggregate masks untriggered or skipped checks | Require run existence, two security jobs `success`, aggregator `success`, no skips, and exact run identity. No run or missing result is `NOT RUN`/blocked, never PASS. |

## 10. Acceptance criteria

- [ ] AC1: Owner has approved reuse of the verified CI/P06 snapshot; no snapshot reconstruction is performed without separate approval.
- [ ] AC2: Before remote use, live target `Linh`, commit ancestry, tree/blob hashes, clean snapshot status, and exact diff are reverified and match section 3 or execution stops.
- [ ] AC3: Current Actions/PR/runner governance is verified by an authorized owner/admin; unknown settings remain blockers.
- [ ] AC4: A real GitHub Actions run is tied to the approved snapshot and captures both PR head SHA and run/merge SHA.
- [ ] AC5: LuaJIT install/version/integrity verification and the actual handler regression command pass with exit code 0.
- [ ] AC6: OPA version/integrity verification and the actual policy test command pass with exit code 0.
- [ ] AC7: Both required jobs and `ci-p06-security` conclude `success`; none is skipped, missing, cancelled or masked.
- [ ] AC8: Run logs/evidence bundle is complete; no P05 or unrelated file appears in PR diff; no approved-scope violation is present.
- [ ] AC9: P06 status is reported as `P06_TEST_PASS` only after AC2–AC8 pass. Otherwise status is `BLOCKED` or `FAIL` with actual evidence; no fabricated result.
- [ ] AC10: An independent reviewer records a separate P06 REVIEW decision before any integration proposal.
- [ ] AC11: Any later integration uses a fresh target comparison, exact path/commit list, post-integration verification, and explicit owner merge approval.

## 11. Rollback or recovery

- This PLAN has no code, workflow, branch, index or remote rollback because it makes none of those changes.
- Before future remote publication, preserve the existing snapshot refs and worktree. If local revalidation fails, stop and retain all commits; do not rewrite history or delete the worktree.
- If an owner-authorized PR/run fails, leave evidence and refs intact, mark the affected gate failed/blocked, and route code/test defects to an approved P06 COOK or workflow defects to CI-00. Do not auto-retry, force-push, reset, clean, or amend.
- If a future PR must be withdrawn, request separate owner authorization and close it through the approved GitHub process; do not delete commits/branches or revert unrelated work as part of this plan.
- If approved changes are later integrated and must be reversed, the integration owner must prepare a separate reviewed revert limited to the exact P06/CI commits and obtain owner approval. Preserve P05 and all unrelated tree/worktree state. Never use `reset --hard` or force push as rollback.

## 12. Completion checklist

- [x] Snapshot commit IDs, parents, trees, file scopes and recorded blob IDs were read-only verified locally.
- [x] Snapshot reuse is preferred; no new branch/worktree or snapshot was created.
- [x] Current baseline drift and inability to query GitHub live are explicit.
- [x] Test commands, evidence requirements, failure handling, independent REVIEW and integration gates are specified.
- [x] P05/root worktree preservation and owner separation are specified.
- [ ] Plan approved by project owner; status remains `DRAFT` until explicit approval.
- [ ] Authorized TEST run completed with evidence; this PLAN does not claim PASS.
- [ ] Independent REVIEW decision recorded.
- [ ] Integration and merge separately authorized and verified.
- [x] P06 handoff updated with this stage and next gates.

## Execution phases and decision gates

| Phase | Input / owner | Planned checks and outputs | Exit criteria | Stop conditions |
|---|---|---|---|---|
| A — Snapshot validation | Existing local snapshot; P06/CI owners | Read-only full SHA/parent/tree/path/blob/status checks; output snapshot manifest | `SNAPSHOT_ANCESTRY_VERIFIED`, `SNAPSHOT_FILE_SCOPE_VERIFIED`, `SNAPSHOT_BLOB_HASH_VERIFIED` | Any missing/mismatched hash/path, dirty snapshot, unexpected parent or remote target ambiguity |
| B — Remote readiness | Project owner/admin + CI-00 owner | Confirm live `Linh`, repository Actions policy, PR trigger permission, hosted runner/quota, branch rules and required-check policy | Written evidence for ability to open an approved PR and observe a run; distinguish workflow capability from merge enforcement | 403/unknown settings, Actions disabled/restricted, no runner/quota, unclear base, or need to change workflow/settings |
| C — Approved remote publication | Project owner authorizes each operation; CI-00 owner handles workflow | Separate authorization for branch/worktree if needed, exact snapshot transfer/push and PR; compare PR diff against the five approved paths | PR contains only CI workflow plus four P06 paths and references expected commit IDs; no P05 changes | No separate permission, stale remote, altered snapshot, unexpected file, or inability to prove PR head |
| D — TEST | Test owner on GitHub-hosted runner | Confirm PR run identity; inspect LuaJIT/OPA logs, exit codes, all job results and aggregate | AC2–AC9; report PASS/FAIL/BLOCKED truthfully | Workflow absent/no run, skipped/missing job, integrity/install/test failure, hash mismatch or scope change |
| E — REVIEW | Independent security reviewer | Inspect approved plan, code diff, test assertions/logs, snapshot provenance, workflow behavior and residual risks | Separate `APPROVE` or `REQUEST CHANGES` record; reviewer did not implement the reviewed changes | Incomplete evidence, any P0/P1 issue, test mismatch or reviewer independence unavailable |
| F — Integration | Integration owner + project owner | Fresh remote check, merge-base/diff/path check, owner-approved integration, post-combination tests and review of resulting SHA | Exact approved commits integrated; post-integration tests pass; no unrelated path changed | Target drift, conflict, P05/P08/other-task scope, missing owner merge approval, or test regression |

### Owner approval matrix

| Gate ID | Action | Owner | Prerequisite | Risk | Approval required |
|---|---|---|---|---|---|
| O1 | Reuse existing snapshot commits | Project owner + P06/CI owners confirm provenance | AC2 local/live revalidation | Stale base or wrong tree | Explicit reuse approval |
| O2 | Create a new worktree | Project owner | Existing snapshot proven unusable; exact path/base selected | Worktree/ref collisions and data confusion | Separate approval; not currently planned |
| O3 | Create a new branch | Project owner/integration owner | Existing snapshot proven unusable | Ref collision and scope drift | Separate approval; not currently planned |
| O4 | Create/rewrite commits | Relevant file owner; project owner | Documented mismatch and approved replacement procedure | History/provenance change | Separate approval; no amend/rebase allowed by default |
| O5 | Push CI snapshot commit | CI-00 owner/project owner | Governance and exact one-file diff verified | Remote mutation | Explicit SHA-specific push approval |
| O6 | Push P06 snapshot commit | P06 owner/project owner | Four-file diff/hash verified; CI commit dependency accounted for | Remote mutation and P06 exposure | Explicit SHA-specific push approval |
| O7 | Open PR to `Linh` | Project owner/integration owner | Current remote verified; target/diff and trigger path confirmed | PR may include stale-base merge or unrelated changes | Separate PR approval |
| O8 | Trigger/read GitHub Actions run | Project owner or authorized test owner | PR contains workflow and P06 snapshot; Actions policy permits | Runner usage/billing; untrusted code policy | Explicit remote execution approval |
| O9 | Change Actions/ruleset/required checks | Repository administrator | Evidence of exact missing setting and reviewed change | Repository-wide enforcement impact | Separate settings approval |
| O10 | Retry after any failure | Project owner + task owner | Failure classified and retry scope documented | Repeated remote execution, masking first failure | Separate retry approval; never automatic |
| O11 | Independent security review | Project owner appoints reviewer | Complete T3 evidence | Reviewer conflict/false assurance | Explicit review request; independent person/agent |
| O12 | Merge to `Linh` | Project owner/integration owner | TEST and independent REVIEW approved; fresh target check | Integrates security and CI changes | Separate merge approval |

### Workflow bootstrap and trigger gate

The snapshot workflow is introduced on the PR head, while the base `Linh` does not contain it at the SCOUT reference. The planned test requires an authorized PR whose head contains both CI commit `fddc9a3` and P06 commit `271e0e7`, targeting the then-current `Linh`. Do not assume that a local workflow file or push is enough. Before publication, confirm repository policy permits same-repository `pull_request` workflows. After PR creation, inspect the Actions tab and confirm an actual run exists for that PR; if it does not, stop and ask the CI-00 owner whether a separate bootstrap PR or approved trigger adjustment is needed. No trigger/settings changes are authorized here. GitHub documents the `pull_request` event and its PR merge-ref behavior at [Events that trigger workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request); this general documentation does not verify this repository’s policy or guarantee a run.

### Failure handling

| Situation | Response and owner | Gate outcome |
|---|---|---|
| Workflow does not trigger | Capture PR/ref/settings evidence; stop; CI-00 owner evaluates bootstrap path under separate scope | `BLOCKED`; no test result |
| LuaJIT package install/version/checksum fails | Preserve log; stop without fallback; CI-00 owner reviews pin/source | `FAIL` for executed job or `BLOCKED` if runner setup never reaches test; no PASS |
| Lua handler test fails | Save complete output/exit; P06 owner triages; request separate COOK if source/test change is needed | `FAIL`; no self-fix in TEST |
| OPA download/checksum/version/test fails | Preserve version/checksum/test logs; CI-00 owner handles runner pin, P06 owner handles policy/test defect | `FAIL` or setup `BLOCKED`; no fallback/latest |
| Aggregator skipped, missing or not success | Inspect needs/result graph; CI-00 owner reviews workflow; do not interpret green PR summary as success | Security gate not passed |
| Runner unavailable/quota exhausted | Owner/admin confirms runner/billing status; request separate environment action if needed | `BLOCKED`; never treat as test failure or pass |
| Snapshot/head/blob mismatch | Freeze evidence; stop publication/testing; owners decide whether a new scoped snapshot plan is needed | `BLOCKED`; preserve current refs/worktrees |
| PR has extra paths/P05 files | Do not merge or repair by broad staging; integration owner isolates cause under separate approval | Scope failure; `FAIL`/`BLOCKED` |
| P05 integrity concern resurfaces | Do not touch P05 files or metadata; preserve all work; ask P05/project owner to resolve separately | P06 execution pauses if provenance/target is affected |
| GitHub PR cannot be created | Record permission/error and stop; owner grants/uses authorized path | `BLOCKED`; no alternate credentials or API workaround |

### Pre-TEST, REVIEW and integration gates

**Before TEST:** owner approves this plan and snapshot reuse; exact commits/blobs/status are reverified; live remote `Linh` and base are read successfully; GitHub Actions/runner/PR governance is verified; separate publication, PR and execution permissions are granted; the PR diff is exactly the workflow plus four P06 paths; the actual workflow run is confirmed on that PR.

**Before REVIEW:** both LuaJIT and OPA tests actually executed and passed on the identified snapshot/run; aggregator succeeded; no security job skipped; logs/exit codes and head/base/merge identities are complete; no P0/P1 blocker or scope violation remains. Request a reviewer independent of the implementation.

**Before integration/merge:** independent REVIEW is `APPROVE`; owner accepts remaining limitations (handler-level, no auth E2E, policy has no allow rule); fresh remote target and merge-base are checked; exact commit/path set is approved; post-combination tests run on the resulting SHA; repository protections are verified; project owner grants merge approval. `P06_TEST_PASS` is not `REVIEW_APPROVED` or merge authorization.
