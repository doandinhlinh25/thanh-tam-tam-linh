# CI-00 — Pre-COOK Gate Verification

- **Task:** `2026-11-03-ci-platform`
- **Stage/mode:** `PRE_COOK_GATE_VERIFICATION` / `READ_ONLY_VERIFICATION`
- **Date:** 2026-11-03
- **Priority:** `P0-INFRA`
- **Plan:** `docs/plans/2026-11-03/ci-platform.md` — remains `Status: DRAFT`; PLAN R3 conclusion `PLAN_R3_BLOCKED`
- **Handoff:** `docs/handoffs/2026-11-03-ci-platform.md`
- **Conclusion:** `PRE_COOK_GATES_READY_FOR_OWNER_APPROVAL`

This report is evidence for the project owner to decide whether to approve Phase 1 COOK. It does not approve the plan, start COOK, enable CI, or authorize Git/remote operations.

## 1. Scope and source review

Read `AGENTS.md`, `docs/workflow/README.md`, CI SCOUT report, CI plan and handoff, P06 approved plan, P06 TEST R1/R2 reports, P06 environment reports, P05 handoff/reports, and the actual P06 handler and policy tests. The workflow directory is absent. No product, test, plan, workflow, GitHub setting, branch, worktree, or remote was changed by this verification.

The production handler currently fails closed for encode/request/HTTP/decode errors by calling `opa_failure` and returning configured `unavailable_status`; the current harness covers both `fail_open` booleans and expects unavailable responses. The harness stubs `cjson.safe`, `resty.http`, and Kong globals, loads the production handler with `dofile`, and is handler-level verification only. The OPA policy has `default decision` with `allow: false`; the tests cover default deny, empty input, missing request fields, and untrusted identity headers. The Rego files import `rego.v1`. No test was run here; R1/R2 records still say the mandatory Lua/OPA suites were blocked.

## 2. Git integrity

Read-only commands were run with per-command `git -c safe.directory=C:/Users/User/MyProjects/thanh-tam-tam-linh` because the sandbox user is not the repository owner. No persistent Git config changed.

| Check | Result |
|---|---|
| Branch | `Linh` |
| HEAD | `6619a1d444a39ca8099f2b99e54a6ea37339192a` — matches reference baseline |
| Working tree | Dirty before and after; existing modified and untracked P05/P06/other task paths preserved |
| `git diff --check` | Exit 0 |
| Worktrees | Existing P05 and other task worktrees listed; none created or modified |

### P05 anomaly

| File | Current main checkout | HEAD/index/worktree blob | Isolated P05 worktree |
|---|---|---|---|
| `apps/web/src/app/App.test.tsx` | Not modified | `810d3e125254cae931f585e9866b60f0fa6562e2` (all equal) | Commit `3d9ace60300733a500e0c35016b1377706e2fcff` and worktree: `2464a54aa05e0994b698d8a7e1792793fb819dfb` |
| `apps/web/src/features/student/pages/StudentDocumentsPage.tsx` | Not modified | `504adfa188feb7e46a0f14ec92b63e4ca1caa3f7` (all equal) | Same P05 commit/worktree: `cc67e79f1f6aabb676aef714646697f1b666f147` |

SCOUT and P06 test reports recorded the two paths as modified in the main checkout. P05 COOK R3 report and isolated commit contain the distinct P05 content. These facts show the current main checkout is at its HEAD versions and P05 content exists in its isolated commit/worktree. No saved before-transition hashes prove exactly how the dirty main state was reconciled. Therefore retain `GIT_INTEGRITY_REVIEW_REQUIRED`; no loss is established and no file was restored or altered.

**Impact on CI COOK vs later snapshot operations:** creating only the proposed new workflow and CI documentation does not require touching either frontend file, so the anomaly is not a technical dependency of those file edits. It remains a hard stop for any branch/worktree creation, transfer, staging, commit, or other Git operation that might affect those frontend paths until the P05 owner resolves it. It also remains a pre-TEST snapshot hygiene issue; owner should explicitly accept the containment boundary before COOK. This verification did not perform those operations.

## 3. Phase 1 runtime pins

| Component | Version | Source | Integrity verification | Compatibility evidence | Status |
|---|---|---|---|---|---|
| Hosted runner | `ubuntu-24.04` | Phase 1 design and GitHub-hosted Ubuntu target; runtime availability/billing is repository-level governance | Runner image is managed by GitHub; image is not digest-pinned. Record `ImageOS`/`ImageVersion` in future run. | No workflow run. Need owner to verify hosted-runner entitlement. | Candidate; not tested |
| LuaJIT | `2.1.0+git20231223.c525bcb+dfsg-1ubuntu0.1`, Ubuntu Noble amd64 | [Ubuntu package index](https://packages.ubuntu.com/noble/luajit) lists this exact Noble amd64 package. | Ubuntu download page lists SHA-256 `c7667a3db792eeb16acbac1a9d304e39da2605e5835feaca77e96208e9aa6090` for the `.deb`; use signed Ubuntu archive metadata and an exact package version in CI. | LuaJIT supplies Lua 5.1-compatible API. Existing harness stubs Kong/OpenResty dependencies and invokes production handler, but has not run on this runtime. Not Kong/OpenResty E2E. | Source verified; runtime `NOT TESTED` |
| OPA | `v1.22.0`, Linux amd64 | [Official OPA v1.22.0 release](https://github.com/open-policy-agent/opa/releases/tag/v1.22.0) identifies the immutable, verified release. Release asset `opa_linux_amd64_static` SHA-256 is `791790254c598a942eb140959bcec9a47f844535a632fd01d11d870ba2a47047`. | Download the exact official asset, check `sha256sum` against the literal reviewed digest before execution, then record `opa version`. | Current repository policy/tests import `rego.v1`; OPA documentation states the import is supported from v0.59.0 onward and is a no-op in v1.0+. Actual `opa test` on v1.22.0 remains unrun. | Source/asset verified; runtime `NOT TESTED` |

LuaJIT install/test proposal (future CI only): install the exact Ubuntu package from the runner’s Noble signed package indexes; fail closed if that version is unavailable, rather than fall back to a floating version. Run `luajit -v` and `luajit infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua`.

OPA proposed test command (future CI only): verify the official binary digest, run `opa version`, then `opa test infrastructure/gateway/opa/policies -v`. The official OPA release notes also state static binaries are deprecated; v1.22.0 still publishes the static Linux amd64 asset and checksum. COOK should either use this exact published asset with checksum validation or have the owner approve a different official Linux amd64 asset and its separately verified digest. Do not silently substitute an asset.

Evidence sources also include [Ubuntu’s package download/checksum page](https://packages.ubuntu.com/noble/amd64/luajit/download), [OPA `rego.v1` compatibility guidance](https://www.openpolicyagent.org/projects/regal/rules/imports/use-rego-v1), and the [OPA policy-language import reference](https://www.openpolicyagent.org/docs/policy-reference/keywords/import). Source metadata does not establish runtime test PASS.

## 4. GitHub Actions supply chain

| Action | Full SHA | Official evidence | Scope | Status |
|---|---|---|---|---|
| `actions/checkout` v7.0.1 | `3d3c42e5aac5ba805825da76410c181273ba90b1` | [Official commit page](https://github.com/actions/checkout/commit/3d3c42e5aac5ba805825da76410c181273ba90b1) shows the full commit and v7.0.1 release preparation. | Needed in Phase 1 to fetch the PR snapshot. | Full immutable SHA verified; recheck at COOK; no action executed here. |

No setup-node/java/python action, third-party runtime installer, cache, or artifact action is needed for Phase 1. Those setup actions in PLAN R2 belong to Phase 2 and do not block Phase 1. A full SHA is immutable but is not by itself an action security review.

## 5. GitHub governance

The public repository page was readable and showed repository visibility `Public` and default branch `main` at retrieval. The ruleset page and GitHub REST API were not accessible from this sandbox. API requests failed with a network permission error (exit 1); no token was printed or requested. Historical evidence in the plan/handoff says ruleset `Protect main` was active, required one approval and had no required checks at the earlier inspection; this is not current verification.

| Setting | Current evidence | State | Owner verification |
|---|---|---|---|
| Visibility/default branch | Public repository page showed `Public` / `main` | Observed on public page; settings API not read | Confirm in Settings → General |
| Actions enabled and allowed actions | REST API unavailable | `OWNER_VERIFICATION_REQUIRED` | Settings → Actions → General; confirm Actions enabled and `actions/checkout` permitted |
| GitHub-hosted runner availability/billing/quota | Not observable via local checkout/public page | `OWNER_VERIFICATION_REQUIRED` | Confirm plan quota and ubuntu-24.04 hosted runner availability |
| Rulesets / required checks | Ruleset page/API inaccessible; prior evidence is historical | `OWNER_VERIFICATION_REQUIRED` | Settings → Rules → Rulesets; confirm target branch, active enforcement and eventual check name |
| `Linh` branch rules | Prior API inspection returned 403 | `OWNER_VERIFICATION_REQUIRED` | Confirm whether `Linh` has branch protection/ruleset |
| Merge queue, fork PR policy, retention | Not observable | `OWNER_VERIFICATION_REQUIRED` | Confirm whether merge queue is used, PR jobs run for forks, and artifact retention policy |

Writing workflow YAML is independent of GitHub Actions permission. Running PR CI depends on Actions enablement and eligible hosted runners. Enforcing a merge gate additionally requires a current required-check rule on the selected protected target and successful check-name matching. A PR approval requirement alone is not a CI required check.

## 6. Phase 1 workflow readiness

The proposed one-workflow Phase 1 design is sufficiently concrete for owner review:

- `gateway-lua`: exact harness command, LuaJIT version log, timeout, fail on nonzero.
- `gateway-opa`: exact policy command, checksum/version verification, timeout, fail on nonzero.
- `ci-p06-security`: fixed `needs` on the two jobs and only passes when both results are literal `success`.
- Minimal permission `contents: read`; no secrets, deploy, `pull_request_target`, privileged/self-hosted runner, path filter, or `continue-on-error` for security jobs.
- `actionlint` v1.7.12 exists as the proposed pinned standalone workflow validator; its release archive checksum is in PLAN R2. It must be checksum-verified and actually run before workflow TEST.
- Aggregator validation must exercise successful pair, either job failure, cancellation, skipped job, missing result, and workflow-not-triggered. No test has been performed in this verification.

No workflow exists yet and no YAML syntax validation or test has run. GitHub workflow semantics and required-check name must be validated in the eventual PR run; this section is design readiness, not CI PASS.

## 7. P06 snapshot isolation

Exactly four P06 paths are in the plan:

| Path | Current state | Current blob / SHA-256 | P06 owner scope |
|---|---|---|---|
| `infrastructure/gateway/README.md` | tracked, modified | Git blob `749d05dbda804ae09a85ded0f055e179a9e5af57`; working bytes SHA-256 not separately computed | A04 documentation |
| `infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua` | tracked, modified | Git blob `949d55890513cf2963e9f4bd2d8c6c1d9bf2f16d`; working bytes SHA-256 not separately computed | A01 fail-closed behavior |
| `infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua` | untracked | Git blob `8268cc98ed39e5b531e585e9eb16679c329c6bec` (hash of current working bytes) | A02 Lua regression harness |
| `infrastructure/gateway/opa/policies/authz_test.rego` | tracked, modified | Git blob `707f346cd7945adbac456abcdd6465ff63098f0b`; working bytes SHA-256 not separately computed | A03 deny regression tests |

These are the only four P06 snapshot paths. `schema.lua`, `authz.rego`, `kong.yml`, and `compose.yaml` are tracked and match HEAD in the current checkout. No P05 path is in the snapshot. Baseline candidate is current `Linh` HEAD `6619a1d444a39ca8099f2b99e54a6ea37339192a`; its relationship to the selected remote PR base must be reconfirmed when the owner authorizes snapshot preparation. The P06 contents are locally present and documented in P06 COOK/TEST reports, but have no commit/blob identity on the baseline branch yet.

Proposed owner-authorized later process: use an isolated worktree/branch from a recorded base; copy only these four paths; compare exact reviewed blobs and `git diff --name-status`; confirm `git status` contains no P05/other path; inspect full diff; then seek separate approval for a P06-only commit. Add the CI workflow in a separate CI-00 commit on the same authorized PR ref before triggering the run. Push/PR/trigger each require explicit approval. Verify Actions `event`, `ref`, and `github.sha` against the intended snapshot commit. This process is not performed now; because of `GIT_INTEGRITY_REVIEW_REQUIRED`, do not begin any Git transfer/staging operation until the P05 owner resolves or explicitly accepts the isolated-worktree boundary.

## 8. Gate matrix

| Gate | Requirement | Evidence | State | Blocks COOK? | Owner action |
|---|---|---|---|---:|---|
| PRE-COOK C1 | Approve DRAFT plan and exact Phase 1 whitelist | Technical design and whitelist in CI plan; no approval/status change in this task | Owner decision pending | Yes | Explicitly approve plan/status and `.github/workflows/ci.yml` plus CI docs/report only |
| PRE-COOK C2 | Select Ubuntu 24.04, exact LuaJIT and OPA pins; accept fail-closed installation/checksum behavior | Official source/package/release data; compatibility is `NOT TESTED` | Candidate evidence ready for decision | Owner choice | Approve pins; acknowledge actual compatibility runs are later TEST gates |
| PRE-COOK C3 | Accept checkout action SHA and least-privilege design | Full official commit verified; no other Phase 1 action needed | Evidence ready; approval pending | Owner choice | Approve/reject checkout pin and trigger/permission design |
| PRE-COOK C4 | Handle P05 integrity anomaly | Current main files match HEAD; distinct P05 branch retains changes; exact dirty-transition history not proven | `GIT_INTEGRITY_REVIEW_REQUIRED` | Not a dependency for editing only the workflow/docs; blocks Git snapshot operations affecting P05 paths | P05 owner to confirm provenance; owner explicitly accept containment boundary for Phase 1 COOK |
| PRE-CI TEST T1 | Workflow syntax and runner tests; both real security suites execute on exact P06 snapshot PR SHA | No workflow/run; P06 remains uncommitted | Not ready | No | Authorize isolated snapshot, commit, push/PR/trigger separately; confirm Actions and hosted runner availability |
| PRE-MERGE M1 | Required check enabled on selected protected target; both jobs PASS; no missing/skipped; independent review and owner approval | Current rule settings not accessible; P06 TEST R2 was blocked | Not ready | No, not for COOK | Verify current branch/ruleset and check name; require TEST PASS and REVIEW before merge |

Phase 2 Node/frontend/Java/Python jobs are not a prerequisite for Phase 1. P08 Compose E2E remains deferred.

## 9. Exact proposed COOK whitelist

- `.github/workflows/ci.yml`
- `docs/plans/2026-11-03/ci-platform.md`
- `docs/handoffs/2026-11-03-ci-platform.md`
- `docs/reports/2026-11-03/2026-11-03-ci-platform-pre-cook-gates.md`

All other files, including P06/P05 source/tests, manifests, lockfiles, other workflow paths, repository settings and existing artifacts, are `SCOPE_APPROVAL_REQUIRED`. This verification modified only the report and the CI-00 handoff. The plan remains untouched and `DRAFT`.

## 10. Owner decision matrix and conclusion

| Decision | Recommendation / required response |
|---|---|
| Approve Phase 1 COOK plan and whitelist | Approve only `.github/workflows/ci.yml` and listed CI-00 documents; plan status must be explicitly changed to `APPROVED` by owner before COOK. |
| Runtime pins | Accept the exact Ubuntu 24.04, LuaJIT Noble package, OPA v1.22.0 asset/checksum candidates; tests remain `NOT TESTED`. |
| P05 integrity | Ask P05 owner to reconcile history. If owner accepts containment, Phase 1 may edit only its whitelist, but do not run snapshot Git operations until separate approval. |
| GitHub governance | Confirm Actions enabled/allowlist, runner quota, selected target, branch/ruleset, required check name, fork policy, merge queue and retention. |
| Snapshot and remote CI | Separately approve future isolated P06 snapshot, commit, push/PR and workflow trigger. None is authorized here. |

**Conclusion: `PRE_COOK_GATES_READY_FOR_OWNER_APPROVAL`.** Sufficient technical evidence exists for the owner to decide on a narrowly scoped Phase 1 COOK. This does not mean the plan is approved or that CI can run or gate merges: the plan is still `DRAFT`, runtime compatibility is `NOT TESTED`, GitHub governance requires owner verification, and P05 retains `GIT_INTEGRITY_REVIEW_REQUIRED`. COOK must stop at the proposed whitelist and avoid P05 paths; TEST remains gated on an authorized, exact P06 snapshot and verified GitHub runner/settings.

## 11. Commands and evidence performed

- Git read-only: `git -c safe.directory=... status --short --branch`, `rev-parse HEAD`, `diff --check`, `worktree list --porcelain`, `ls-files`, `rev-parse HEAD:<path>`, `hash-object <path>`, and per-path status. HEAD matched baseline; `diff --check` exit 0.
- GitHub API read-only: `gh api repos/...`, Actions permissions, and rulesets endpoints all failed with network socket permission error, exit 1. No token was output.
- Public web inspection: repository page showed `Public` and `main`; ruleset page fetch was unavailable. Official OPA release and Ubuntu Noble package pages were consulted. No installed runtime, workflow validator, test command, or CI workflow was executed.
- No Git remote was fetched/queried from Git itself; no remote configuration or ref was changed.

