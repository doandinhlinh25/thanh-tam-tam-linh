# CI-00 TEST Phase 1 — Remote Execution Preflight

**Task:** `2026-11-03-ci-platform`  
**Stage:** `TEST_PHASE1_PREFLIGHT` — read-only verification  
**Conclusion:** `TEST_PHASE1_PREFLIGHT_BLOCKED`  
**Plan:** Phase 1 approved for local CI workflow implementation only. Remote snapshot, push/PR, workflow execution, and repository settings require separate owner authorization.

## 1. Git branch and baseline

Read-only commands were run against the current checkout, using per-command `git -c safe.directory=C:/Users/User/MyProjects/thanh-tam-tam-linh` where needed. No persistent Git configuration was changed.

| Check | Result |
|---|---|
| Current branch | `Linh` — matches the user-confirmed branch |
| Local HEAD | `6619a1d444a39ca8099f2b99e54a6ea37339192a` — exact requested baseline |
| Remote `origin/Linh` | GitHub reports the same SHA |
| Live `main` | `8aaceec1c4d4958e69536c622ad78dc58825ad29` |
| `git diff --check` | Exit 0 |
| Staged changes | None observed |
| Worktree | Dirty before this report; existing tracked modifications and untracked artifacts were preserved |

The working tree contains pre-existing P05/P06 and other task changes. Among them, the P06 handler and README are modified, the P06 Lua test and workflow are untracked, and unrelated documentation/test artifacts are present. No Git operation that changes refs, index, or files was performed. This report and the handoff update are the only files written by this preflight.

### P05 integrity safeguard

`GIT_INTEGRITY_REVIEW_REQUIRED` remains open for `apps/web/src/app/App.test.tsx` and `apps/web/src/features/student/pages/StudentDocumentsPage.tsx`. This preflight did not edit, restore, transfer, or run path-specific Git operations on those files. They are excluded from the P06 snapshot and all CI scope. The unresolved anomaly does not invalidate the current static review, but it remains a stop condition for any later branch/worktree preparation that could carry unrelated working-tree content.

## 2. Workflow static validation

The local workflow exists at `.github/workflows/ci.yml`; its current Git blob is `2e68fc14619f175a8f0552f58f313a77984a6671`. It is untracked locally and is **not** present on remote `Linh` at the baseline SHA.

| Check | Evidence | Result |
|---|---|---|
| YAML parse and expected job IDs / trigger | PyYAML `BaseLoader`; asserted jobs `gateway-lua`, `gateway-opa`, `ci-p06-security` and sole trigger `pull_request`; exit 0 | `PASS` — static parse only |
| Workflow static structure/security | Direct read of full YAML: hosted Ubuntu runner; `pull_request`; no `pull_request_target`, `push`, path filter, secrets, deploy, self-hosted runner, `continue-on-error`, or `|| true`; read-only `contents` permission; bounded job timeouts | `PASS` — source inspection, not GitHub schema/runtime execution |
| Checkout action pin | Full SHA `3d3c42e5aac5ba805825da76410c181273ba90b1`; exact official `actions/checkout` commit page identifies it as v7.0.1 | `PASS` — immutable ref provenance checked |
| `actionlint` | `Get-Command actionlint` found no executable | `NOT RUN — TOOL UNAVAILABLE` |
| Bash syntax check | `bash.exe` is the WSL launcher; invocation returned `E_ACCESSDENIED` (`Bash/Service/CreateInstance/E_ACCESSDENIED`) | `BLOCKED — E_ACCESSDENIED`; not a workflow failure result |
| `git diff --check` | Read-only Git validation; exit 0 | `PASS` |

The local workflow pins `ubuntu-24.04`, LuaJIT Ubuntu Noble amd64 package `2.1.0+git20231223.c525bcb+dfsg-1ubuntu0.1` with SHA-256 `c7667a3db792eeb16acbac1a9d304e39da2605e5835feaca77e96208e9aa6090`, and OPA v1.22.0 Linux amd64 static binary with SHA-256 `791790254c598a942eb140959bcec9a47f844535a632fd01d11d870ba2a47047`. The LuaJIT version and digest match the Ubuntu Noble package publication. OPA v1.22.0 is a fixed official release and the workflow verifies the downloaded asset hash before execution; compatibility with the repo tests remains **NOT TESTED**. OPA's release page labels the release immutable and its signed tag verified. The static binary release asset is marked deprecated in the approved plan evidence; replacement must be reviewed and pinned separately if the asset becomes unavailable. No download or runtime invocation occurred in this preflight.

## 3. P06 Lua handler audit

File: `infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua` (untracked; current Git blob `8268cc98ed39e5b531e585e9eb16679c329c6bec`). It loads the actual production handler via `dofile`, with explicit stubs for `cjson.safe`, `resty.http`, and Kong globals. The test matrix loops through both `fail_open=false` and `fail_open=true` for timeout, connection failure, HTTP 400/500, malformed JSON, missing decision and decision shapes. Assertions cover unavailable status/termination for dependency errors, deny behavior, object and boolean decision compatibility, and identity fields not entering OPA input when `forward_headers` is empty.

Coverage is present in source, but no LuaJIT runner is available here and the suite was not executed. Therefore:

- `TEST_CODE_PRESENT` — confirmed by inspection.
- `TEST_EXECUTED_PASS` — **not established**.
- The harness is handler-level with mocks; it does not prove Kong/OpenResty E2E or runtime authentication trust boundaries.

The production handler has no `fail_open` bypass in the inspected failure path: dependency/HTTP/decode failures return configured `unavailable_status`. The existing `result == true` compatibility branch remains, as required by deferred D01. No Lua regression result is claimed.

## 4. OPA policy audit

Files inspected: `infrastructure/gateway/opa/policies/authz.rego` and `authz_test.rego`. The policy uses object-shaped decisions and default deny; no allow rule is present. Tests cover default/empty input, required-field omissions, spoofed identity-header inputs and existing deny scenarios. The new regression file is modified locally, current blob `707f346cd7945adbac456abcdd6465ff63098f0b`; policy `authz.rego` is unchanged from baseline.

The workflow command is `opa test infrastructure/gateway/opa/policies -v`, preceded by version reporting and SHA-256 verification of the pinned Linux amd64 release asset. No OPA binary was run and no Rego test passed in this preflight. `P06 TEST R1/R2` still records the security suites as blocked/not run; it is not evidence for this run.

## 5. Aggregator `ci-p06-security`

Static inspection confirms exact dependencies on `gateway-lua` and `gateway-opa`, `if: ${{ always() }}`, and a shell condition that succeeds only when both `needs.*.result` values equal the literal `success`. The aggregator does not use `continue-on-error`.

| Lua result | OPA result | Static expected result |
|---|---|---|
| success | success | PASS |
| failure | success, or inverse | FAIL |
| skipped | success, or inverse | FAIL |
| cancelled | success, or inverse | Cannot PASS |
| missing/empty result | success, or inverse | Cannot PASS |
| workflow not triggered/cancelled | No successful required check is produced | Not a PASS |

This is a static reading of the expression, not a simulated GitHub scheduler test. No false-PASS defect was identified in the inspected aggregator. Required status-check enforcement has not been configured/verified, so a green aggregator alone is not currently an enforced merge gate.

## 6. GitHub repository readiness

Read-only GitHub connector queries returned:

| Setting / object | Current evidence |
|---|---|
| Repository visibility / default branch | Public; default branch `main` |
| Remote `Linh` | Exists at `6619a1d444a39ca8099f2b99e54a6ea37339192a`; branch API summary reports `protected: false` |
| Workflow on remote `Linh` | `404` for `.github/workflows/ci.yml` |
| P06 Lua test on remote `Linh` | `404` for `handler_spec.lua` |
| Workflow runs on `Linh` | Read-only runs query returned `total_count: 0` |
| Ruleset | Active `Protect main`, applies to default branch; pull request requires one approving review; no required status-check rule was returned |
| Actions enabled/allowlist, hosted runner entitlement, billing/quota, fork PR policy | Not verifiable through the available connector; `OWNER_VERIFICATION_REQUIRED` |
| `Linh` protection detail endpoint | `403 Resource not accessible by integration`; do not infer settings beyond the branch summary |

There is no evidence that GitHub Actions is disabled; there is also no evidence here that it is enabled and usable. Workflow authoring, workflow execution and merge enforcement are separate gates. No GitHub settings were changed and no workflow was triggered.

## 7. CI and P06 snapshot isolation

### CI workflow snapshot

- Exact executable CI file: `.github/workflows/ci.yml` (untracked local blob `2e68fc14619f175a8f0552f58f313a77984a6671`).
- Local base: `6619a1d444a39ca8099f2b99e54a6ea37339192a`.
- Remote `Linh` is currently at the same base and does not contain the workflow.
- The plan/handoff/report are documentation artifacts, not required to execute the workflow. Keep any eventual CI commit limited to its separately approved file list.

### P06 security snapshot — exactly four paths

| Path | Current state | Current blob SHA |
|---|---|---|
| `infrastructure/gateway/README.md` | tracked, modified | `749d05dbda804ae09a85ded0f055e179a9e5af57` |
| `infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua` | tracked, modified | `949d55890513cf2963e9f4bd2d8c6c1d9bf2f16d` |
| `infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua` | untracked | `8268cc98ed39e5b531e585e9eb16679c329c6bec` |
| `infrastructure/gateway/opa/policies/authz_test.rego` | tracked, modified | `707f346cd7945adbac456abcdd6465ff63098f0b` |

The other P06 candidates are not part of this approved snapshot: `schema.lua`, `authz.rego`, `kong.yml`, and `compose.yaml` match the baseline. The remote `Linh` is still at baseline; at least the Lua test and workflow are absent remotely. No P06 file has been committed or uploaded by this preflight.

**Safe sequence, for separately approved execution:** (1) close or explicitly contain the P05 integrity review; (2) obtain owner approval to create an isolated branch/worktree from the exact selected base; (3) copy only the four listed P06 paths and verify each blob plus `git diff --name-status`; reject any P05/other-task path; (4) create a dedicated P06 snapshot commit only after separate commit approval; (5) add the CI workflow as a separate commit on that isolated branch; (6) verify the resulting branch diff and commit IDs; (7) push only after push approval; (8) open a PR only after PR approval. Ensure the PR head includes both workflow and P06 test snapshot before opening it, so the `pull_request` run cannot execute against a head missing the tests. Then verify the PR head SHA equals the workflow run's `head_sha`/`github.sha`, inspect both required job results and aggregator, and retain logs. Do not rely on the local dirty tree as a hosted-runner input.

This procedure is a design only; no branch, worktree, commit, push, PR or run was created.

## 8. Owner approval matrix

| Action | Scope | Risk / gate | Current status |
|---|---|---|---|
| Create isolated branch/worktree | Local Git refs and worktree | Must avoid dirty shared tree; P05 integrity review needs closure/containment | Separate approval required; not done |
| Transfer exact P06 snapshot | Four paths listed above | Wrong file/blob could include P05 or unrelated work | Separate approval required; not done |
| Transfer CI workflow snapshot | `.github/workflows/ci.yml` | Remote file is absent at current `Linh` SHA | Local workflow implementation approved; isolated transfer still requires approval |
| Commit CI snapshot | CI workflow only, separate commit | Mutates local history | Not authorized here |
| Commit P06 snapshot | Exact four paths, separate commit | Mutates local history and packages product changes | Separate approval required |
| Push branch | Approved isolated branch only | Remote mutation and may trigger automation | Separate approval required |
| Open PR | Isolated branch to owner-selected target | Triggers `pull_request` workflow if enabled | Separate approval required |
| Trigger GitHub Actions | PR event / rerun | Consumes hosted-runner minutes; executes code | Not performed; owner approval required |
| Configure required checks | Repository rules | Changes merge enforcement | Owner/admin approval required |
| Merge | Protected target branch | Integrates CI/P06 | Not authorized; requires real test PASS, independent security review and owner approval |

## 9. Findings and final gate

- **Static workflow:** No obvious trigger, permission, dependency, or aggregator false-PASS defect was found in source inspection. YAML parse and `git diff --check` passed.
- **Runtime security tests:** LuaJIT and OPA tests were not run. No `CI_PASS` or `P06_TEST_PASS` is claimed.
- **Remote availability:** Current remote `Linh` lacks both the workflow and P06 Lua test snapshot; there are zero observed workflow runs on that branch.
- **Governance:** Actions execution entitlement/policy is unverified; no required check is present in the live `Protect main` ruleset response, and `Linh` is reported unprotected.
- **Integrity:** P05 anomaly remains `GIT_INTEGRITY_REVIEW_REQUIRED`.

**Conclusion: `TEST_PHASE1_PREFLIGHT_BLOCKED`**. No workflow security defect was identified by static inspection, but a remote test cannot be prepared as runnable against the intended P06 snapshot until the exact snapshots are isolated and separately authorized, Actions/runner availability is confirmed, and the P05 containment decision is recorded.

### Commands / actions actually performed

- Read-only Git branch, HEAD, status, worktree, and diff checks; `git diff --check` exit 0.
- PyYAML static parse/job-trigger assertions; exit 0.
- `Get-Command actionlint`; tool not found.
- Bash version/syntax availability probe; WSL launcher returned `E_ACCESSDENIED`.
- Read-only GitHub queries for repository, branches, contents, rulesets and workflow runs; no remote writes.
- Direct source, test and workflow inspection.
- No LuaJIT/OPA tests, GitHub Actions run, branch/worktree creation, Git staging, commit, push, PR, settings change or production action.

## 10. Owner actions before remote TEST

1. Decide how to close or contain `GIT_INTEGRITY_REVIEW_REQUIRED` for P05 without altering its files in this task.
2. Confirm GitHub Actions is enabled, allowed actions include the pinned checkout action, and hosted runner quota/billing is available.
3. Approve separately the isolated branch/worktree, exact four-file P06 snapshot, and CI workflow transfer.
4. Approve separate CI/P06 commits, push, PR opening and resulting workflow execution; confirm target branch.
5. Decide whether to configure `ci-p06-security` as a required check (currently not evidenced as required).
6. After the authorized PR run, require actual LuaJIT and OPA tests to pass and verify the run SHA before independent REVIEW. No merge is authorized by this report.

## Evidence links

- [Ubuntu Noble LuaJIT package and SHA-256](https://packages.ubuntu.com/noble/amd64/luajit/download)
- [OPA v1.22.0 official release](https://github.com/open-policy-agent/opa/releases/tag/v1.22.0)
- [Pinned actions/checkout commit](https://github.com/actions/checkout/commit/3d3c42e5aac5ba805825da76410c181273ba90b1)
- [Repository branch Linh](https://github.com/doandinhlinh25/thanh-tam-tam-linh/tree/Linh)
- [Protect main ruleset](https://github.com/doandinhlinh25/thanh-tam-tam-linh/rules/25712741)
