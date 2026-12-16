# CI-00 — COOK Phase 1: Gateway Security CI

- **Task:** `2026-11-03-ci-platform`
- **Stage:** `COOK — PHASE 1`
- **Status:** `COOK_PHASE1_COMPLETE`
- **Owner decision:** `APPROVED — PHASE 1 ONLY` (2026-11-09)
- **Plan:** `docs/plans/2026-11-03/ci-platform.md`
- **Baseline HEAD:** `6619a1d444a39ca8099f2b99e54a6ea37339192a`

## 1. Git baseline and preservation

Preflight branch was `Linhbtvn`; HEAD matched the referenced baseline SHA. No branch switch was made. The working tree was dirty before COOK with existing P06 modifications and many unrelated/untracked task files. `git diff --check` was clean before editing. P05 frontend `GIT_INTEGRITY_REVIEW_REQUIRED` remains; neither frontend path was read for modification, edited, staged, or used in Git operations during COOK.

The existing P06 modified/untracked files were preserved. Changes made in this COOK are limited to the approved workflow and CI documents listed in section 2. No staged changes were created. No refs/worktrees were created; HEAD stayed unchanged. No commit, push, PR, merge, GitHub setting change, workflow dispatch, or remote CI run occurred. Postflight only read the two P05 file hashes; both matched their recorded pre-COOK values. No write, stage, restore, or transfer operation involved those paths.

## 2. Files changed

| File | Plan task | Change |
|---|---|---|
| `.github/workflows/ci.yml` | COOK-01 through COOK-04 | Added pull-request-only workflow with pinned checkout, LuaJIT/OPA jobs, and required Phase 1 aggregator. |
| `docs/plans/2026-11-03/ci-platform.md` | Approval record | Recorded owner approval `APPROVED — PHASE 1 ONLY`; Phase 2 remains `DRAFT`; documented actual branch/HEAD and downstream gates. |
| `docs/handoffs/2026-11-03-ci-platform.md` | COOK handoff | Added Phase 1 implementation and validation evidence. |
| `docs/reports/2026-11-03/2026-11-03-ci-platform-cook-phase1.md` | COOK reporting | This implementation report. |

No helper scripts or product/test/config files were changed.

## 3. Workflow implementation

`.github/workflows/ci.yml` now has:

- Trigger: `pull_request` only; no `push`, `pull_request_target`, branch/path filters, or workflow_dispatch.
- Workflow and job `GITHUB_TOKEN` permissions: `contents: read`.
- GitHub-hosted `ubuntu-24.04` runners, explicit timeouts, no secrets, no deployment, no self-hosted/privileged runner, no `continue-on-error`.
- `actions/checkout` pinned to full SHA `3d3c42e5aac5ba805825da76410c181273ba90b1`.
- `gateway-lua`: confirms `x86_64`, refreshes Ubuntu package metadata, downloads exact LuaJIT Noble amd64 package version, verifies its `.deb` SHA-256, installs it, checks installed version, and runs the existing handler harness.
- `gateway-opa`: confirms `x86_64`, downloads official OPA v1.22.0 Linux amd64 static binary over HTTPS, checks SHA-256 before chmod/execution, logs `opa version`, then runs the current Rego test directory.
- `ci-p06-security`: uses `if: always()` and fixed `needs` on both required jobs; it succeeds only when both result strings equal `success`. Empty/missing, failure, skipped, or cancelled result cannot pass. If the entire workflow is cancelled or never triggers, the aggregate check is cancelled/absent and is not a success.

### Runtime/action pins

| Component | Pin | Verification in workflow |
|---|---|---|
| Runner | `ubuntu-24.04` | GitHub-hosted runner selected; runtime availability not yet tested. |
| LuaJIT | `2.1.0+git20231223.c525bcb+dfsg-1ubuntu0.1` amd64 | SHA-256 `c7667a3db792eeb16acbac1a9d304e39da2605e5835feaca77e96208e9aa6090`, apt package version equality, `luajit -v`. |
| OPA | `v1.22.0`, `opa_linux_amd64_static` | SHA-256 `791790254c598a942eb140959bcec9a47f844535a632fd01d11d870ba2a47047`, then `opa version`. |
| Checkout Action | v7.0.1 full commit SHA | `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1`. |

The official OPA release still publishes the pinned static asset and digest; its release notes mark static binaries deprecated. Phase 1 uses the approved asset specifically and has no floating fallback. A future runtime change needs a reviewed digest/pin update.

## 4. Local static validation

| Command/check | Result |
|---|---|
| PyYAML `yaml.load(..., Loader=yaml.BaseLoader)` | `PASS`, exit 0 — workflow parsed. |
| Inline structural assertions | `PASS`, exit 0 — exactly three job IDs, trigger, permissions, runner/timeouts, and checkout SHA checked. |
| Inline security assertions | `PASS`, exit 0 — expected test commands and digest checks present; aggregator has `always()`, both `needs`, exact success checks; forbidden trigger/`continue-on-error`/`|| true` and common secret token patterns absent. |
| `Get-Command actionlint` | `NOT RUN` — actionlint executable not found in PATH. No tool was installed. |
| Bash syntax check with `bash -n` | `BLOCKED` — available `C:\Windows\System32\bash.exe` is the WSL launcher; `bash --version` returned `E_ACCESSDENIED` before a shell interpreter could parse the workflow scripts. |
| `git diff --check` | `PASS`, exit 0. |

The inline validation parsed and inspected YAML but did not execute GitHub Actions expressions or shell commands in a runner. Bash syntax parsing and actionlint remain unavailable in this environment. YAML/static validation is not runtime evidence.

## 5. Tests and security evidence not produced

Neither LuaJIT nor OPA test commands were run locally or on GitHub. The workflow was not triggered. `gateway-lua` and `gateway-opa` are jobs configured to execute those tests on a future eligible PR, not passing results. P06 TEST remains `BLOCKED_FOR_MERGE` until both actual suites pass against the intended P06 snapshot SHA.

No required status check was configured in GitHub. The name `ci-p06-security` is fixed in workflow, but GitHub ruleset enforcement remains unverified. This report does not claim `CI_PASS`, `P06_TEST_PASS`, or merge readiness.

## 6. COOK postflight

- Actual branch remained `Linhbtvn`; HEAD stayed `6619a1d444a39ca8099f2b99e54a6ea37339192a`.
- The new workflow content was read back and statically validated.
- `git diff --check` passed.
- P05/P06 pre-existing changes remain present. No P05 frontend path, Gateway source, policy, test harness, manifest, lockfile, or Compose/Kong configuration was edited by this COOK.
- Exact created/updated paths are the four files in section 2. No staging, branch/ref/worktree, remote, repository setting, CI run, or production change occurred.

## 7. Outstanding gates and next stage

Before TEST, owner must authorize a P06-only snapshot/PR and CI trigger separately, resolve or explicitly accept the P05 isolation boundary, verify repository Actions allowlist and hosted runner availability, and confirm the Actions run SHA equals the snapshot commit. TEST must prove both suites actually execute and pass, and validate aggregator outcomes including failed/skipped/cancelled/missing jobs. Before merge, configure the stable required check on the selected protected branch and complete independent security REVIEW plus owner approval.

**Cook conclusion:** `COOK_PHASE1_COMPLETE` — implementation and available local static checks completed within the approved scope. Phase 2 stays `DRAFT`. Stop here; no TEST stage was started.
