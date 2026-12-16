# Plan: Centralized GitHub Actions CI for P01–P09

- Task ID: `2026-11-03-ci-platform`
- Status: `APPROVED — PHASE 1 ONLY` (owner approval recorded 2026-11-09)
- Stage: `COOK — PHASE 1`
- Refinement: `PLAN R3` — closes Phase 1 approval gates, records forensic P05 status, verifies Phase 1 runtime/action candidates, and separates COOK/TEST/MERGE approvals.
- Priority: `P0-INFRA`
- Inputs: `docs/reports/2026-11-03/2026-11-03-ci-platform-scout.md`; `docs/handoffs/2026-11-03-ci-platform.md`; approved P06 plan and TEST R1/R2/environment reports; repository manifests, tests, and workflow guide.
- Baseline: branch `Linh`, HEAD `6619a1d444a39ca8099f2b99e54a6ea37339192a`.

## 1. Objective and background

Design a single, security-conscious GitHub Actions workflow with independent jobs for the existing P01–P09 testable scopes, prioritizing P06 LuaJIT/OPA regression coverage. The workflow must fail safely through a stable required aggregator and must never represent a missing or skipped required test as success.

This plan records the CI design and staged implementation status. Phase 1 Gateway Security workflow is implemented under the owner approval recorded below; it has not been run on GitHub. This plan does not authorize repository settings changes, remote operations, or product changes. Phase 2 remains DRAFT and P08 Docker Compose E2E remains deferred. P06 TEST R2 remains `BLOCKED_FOR_MERGE`; workflow configuration is not test evidence.

## 2. Scope and non-goals

### In scope for a later, separately approved COOK

- One final workflow at `.github/workflows/ci.yml`, with stack-specific independent jobs and fail-safe `ci-platform-required` aggregator. During a P06-only Phase 1, use the narrower name `ci-p06-security`.
- Existing Node/TypeScript, frontend, Java/Redis, Python, LuaJIT, and OPA test commands only.
- CI-specific documentation and handoff updates, within the CI-00 owner scope.
- An owner-controlled procedure to isolate the exact P06 snapshot for a PR run.

### Non-goals

- No edits to P01–P09 product code, tests, package manifests, lockfiles, or shared scripts.
- No P08 Compose E2E merge-gate job in the initial workflow; no invented P09 test or endpoint.
- No deployment, production secret, `pull_request_target`, privileged container, self-hosted runner, or repository write permission.
- No commit, push, PR, branch-protection or Actions-settings changes under this PLAN authorization.
- No fabricated action SHA, runtime compatibility claim, test result, or missing dependency treated as PASS.

## 3. Current-state findings

Facts below were rechecked against this checkout; detailed inventory is in the SCOUT report.

- The checkout is `Linh` at `6619a1d444a39ca8099f2b99e54a6ea37339192a`; local `origin/Linh` was reported equal to HEAD in SCOUT. Local graph has `Linh` 23 commits ahead of `main`. GitHub Actions settings/branch protection are not visible from this local source checkout.
- Before CI-00 COOK, `.github/workflows/` did not exist. Phase 1 has since added `.github/workflows/ci.yml`; Phase 2 jobs remain unimplemented. Root Node workspaces use `package-lock.json`; `apps/web` is outside them and has its own lockfile and scripts.
- Root scripts include `npm run build`, `npm run typecheck`, and `npm test`; the last runs root tests, workspace tests, and `test:platform`. Auth/Tenant service-local test files have no workspace test script and need explicit invocation.
- The frontend exposes `typecheck`, `build`, Vitest `test`, and Playwright `test:e2e` scripts. Historical P05 artifacts report 30 Vitest tests passing; Playwright was blocked in that environment for missing Chromium. Those are historical results, not CI results.
- Document Service targets Java 21 and has a Maven Wrapper. Its Redis integration test is conditional on `P03_REDIS_PORT`; CI must start isolated Redis and set that variable so the test is exercised rather than assumption-skipped.
- Chat requires Python `>=3.11`, has `uv.lock`, and uses pytest. Inspected tests use fakes/ASGI transports; no production LLM credentials are in scope.
- P06 has a self-contained Lua handler harness using built-in assertions and stubs, plus Rego tests importing `rego.v1`. Candidate commands are `luajit infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua` and `opa test infrastructure/gateway/opa/policies -v`. P06 TEST R1/R2 did not execute these suites and remains blocked. `handler_spec.lua` exercises the production handler but is handler-level, not Kong/OPA E2E.
- P06 is dirty and local-only in this checkout: handler/README/Rego-test tracked edits and a new Lua test are among working-tree changes; P05 edits and other untracked task artifacts also exist. A hosted runner cannot read this dirty worktree.
- P08 plan is DRAFT and its Compose stack/data cleanup and coverage gaps are unresolved. P09 Scout recommends NO-OP; current root smoke tests cover existing service health only.
- Git commands initially failed with “dubious ownership” because the sandbox account differs from the repository owner. Read-only commands were rerun with per-command `git -c safe.directory=...`; no persistent Git config was changed. `git diff --check` passed. Existing changes were preserved.
- OPA’s official docs state `rego.v1` compatibility from OPA v0.59.0; official release evidence observed for the current date identifies OPA v1.22.0. Candidate pin: `v1.22.0`, to be revalidated at COOK and verified by running tests. Official release page: [OPA releases](https://github.com/open-policy-agent/opa/releases); Rego compatibility: [OPA `rego.v1` import](https://www.openpolicyagent.org/projects/regal/rules/imports/use-rego-v1).
- Runtime candidates based on repository evidence: Node 26 (Node Dockerfile, though no engines pin exists); Java 21 (POM); Python 3.11 (minimum in `pyproject.toml`). Phase 1 LuaJIT and OPA release/checksum sources are specified under PLAN R3, but neither runtime has been installed or tested against the harness. Full-SHA action candidates are recorded in R2; only checkout is required in Phase 1. Runtime/test compatibility and owner selection remain pending.

## 4. Proposed design

Create one `pull_request` workflow, optionally also `workflow_dispatch` for supplemental owner diagnostics, containing independent jobs:

| Stable job ID | Scope | Runner | Candidate command(s) and success condition |
| --- | --- | --- | --- |
| `node-services` | Root Node workspaces, P01 Auth/Tenant focused suites, P07 shared packages, P09 existing health smoke | `ubuntu-24.04` | `npm ci`; `npm run build`; `npm run typecheck`; `npm test`; `npm exec -- tsx --test --test-concurrency=1 services/auth-service/test/security.integration.test.ts`; `npm exec -- tsx --test --test-concurrency=1 services/tenant-service/test/internal.integration.test.ts`. Each command exits 0; focused suites reported separately, not silently omitted. |
| `web` | P05 frontend | `ubuntu-24.04` | `npm ci --prefix apps/web`; `npm run typecheck --prefix apps/web`; `npm run build --prefix apps/web`; `npm test --prefix apps/web -- --run`. Playwright E2E excluded from required initial job until explicitly approved and browser setup is specified. |
| `document-java` | P03 Document | `ubuntu-24.04` + isolated Redis service | `./mvnw -B test` in `services/document-service`, with `P03_REDIS_PORT` pointing to service; fail if Redis test is skipped. Pin Java 21. |
| `chat-python` | P04 Chat | `ubuntu-24.04` | Install pinned Python 3.11 and pinned `uv`; `uv sync --locked --extra dev`; `uv run pytest`. No external provider credentials. |
| `gateway-lua` | P06 A01/A02 handler regression | `ubuntu-24.04` | Install/use verified LuaJIT pin; `luajit infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua`; preserve output and fail on any assertion/exit nonzero. |
| `gateway-opa` | P06 A03 policy regressions | `ubuntu-24.04` | Install/use OPA v1.22.0 only after release verification; `opa version`; `opa test infrastructure/gateway/opa/policies -v`; preserve output and fail on nonzero. |
| `ci-platform-required` (Phase 2+) | Required status check | `ubuntu-24.04` | Depend on every required job. Run with `if: always()`; evaluate each dependency result against exactly `success`; fail if failed, cancelled, skipped, absent or any unexpected result. No required job may use `continue-on-error`, path filters, or conditional skip. |

### Job controls, evidence, cache, and risks

Timeouts below are proposed upper bounds, not measured durations; tune only from hosted-runner evidence. Upload only non-sensitive test reports where a job produces them; otherwise preserve the native command output in Actions logs. No job may dump environment variables or `.env` content.

| Job | Timeout | Evidence | Cache policy | Main job-specific risk |
| --- | ---: | --- | --- | --- |
| `node-services` | 20 min | Per-command exit status and Node test summary; retain failure logs in Actions run. | Optional npm download cache keyed to root `package-lock.json`; Mongo binary cache only if separately verified and keyed/versioned. | MongoMemoryServer cold binary download/network reliability; Auth/Tenant focused tests are otherwise omitted by workspace `--if-present`. |
| `web` | 15 min | Typecheck/build output and Vitest summary. | npm download cache keyed to `apps/web/package-lock.json`; no build/test-result cache shared across trust boundaries. | Frontend lockfile is separate; browser E2E deliberately excluded from required job. |
| `document-java` | 25 min | Maven test summary/JUnit XML; verify Redis test is not skipped. | Maven dependency cache keyed by `services/document-service/pom.xml` and wrapper configuration. | Redis readiness/port and accidental assumption skip. |
| `chat-python` | 15 min | pytest summary and locked sync result. | uv package cache keyed to `uv.lock` and Python version; no virtualenv or test data cache. | uv pin and cache key must not bypass lock validation. |
| `gateway-lua` | 5 min | LuaJIT version, exact command, harness output/exit. | No cache initially; test is small. | Wrong LuaJIT ABI/version or unverified runtime install source. |
| `gateway-opa` | 5 min | OPA version, test names/output and exit code. | No cache initially; binary download verification required. | Unverified binary/checksum or Rego incompatibility. |
| `ci-platform-required` | 5 min | Summary listing every dependency result and final exit. | No cache or artifact. | Missing dependency wiring can invalidate aggregator; static review plus real PR check-name verification required. |

Use GitHub-hosted ephemeral `ubuntu-24.04` runners for each job. Candidate cache actions are third-party actions too and require the same full-SHA verification; omitting cache is preferred over adding an unverified action. Candidate artifact retention is 7 days only where JUnit/plain-text reports are useful and verified free of secrets; otherwise do not upload artifacts. Set workflow concurrency to cancel superseded runs for the same PR/ref while keeping each result attributable to its commit SHA.

The workflow should use explicit workflow and job permissions of `contents: read`, with no secrets. Use `pull_request` for PR gating; a dispatch run is diagnostic only and does not replace the PR check. Do not use path filters on this required workflow. If merge queue is enabled, add `merge_group` before making the check mandatory. P08 remains separate until its plan is approved and its isolated stack lifecycle is reviewed.

### R2-01 — Runtime matrix

| Component | Runtime version | Evidence | Compatibility verification | Pin method | Status |
| --- | --- | --- | --- | --- | --- |
| Node.js | Candidate `26`; no package-level exact version | `infrastructure/node/Dockerfile` is `FROM node:26-alpine`; root and web manifests have no `engines`/`packageManager` declaration; both npm locks are lockfile v3. | CI compatibility not run. Must run root and `apps/web` lockfile installs/build/tests on PR. Setup action must prove Node 26 availability. | `actions/setup-node` with `node-version: 26`; action pinned by full SHA below. Runtime major fixed; patch resolution documented in CI logs. | `CANDIDATE — COMPATIBILITY_TEST_PENDING`; owner confirms 26. |
| Java/JDK | Java `21`; patch level not fixed by POM | `services/document-service/pom.xml` `<java.version>21</java.version>`. Maven Wrapper pins Maven 3.9.11. | No CI run. `./mvnw -B test` with the Redis-backed case required. | Temurin 21 through `actions/setup-java`; action full SHA. Pinning major retains vendor patch updates; owner must accept or specify an exact JDK patch. | `CANDIDATE — COMPATIBILITY_TEST_PENDING`. |
| Python | Minimum `>=3.11`; candidate `3.11` | `services/chat-service/pyproject.toml`; `uv.lock` has `requires-python = ">=3.11"`, lock format `version = 1`, `revision = 3`. | No CI run; exact Python patch not constrained by lock. Run locked sync and all pytest tests. | `actions/setup-python` with exact `3.11` minor; patch resolution is logged and reviewed. | `CANDIDATE — COMPATIBILITY_TEST_PENDING`; owner confirms patch policy. |
| uv | Candidate exact `0.13.5` | `uv.lock` does not pin the executable. Candidate release 0.13.5 is signed/immutable (2026-10-21), close to the lockfile's October package timestamps; this is a selection rationale, not proof that it generated this lock. | `uv sync --locked --extra dev` on the exact checkout is required; not run in PLAN (`COMPATIBILITY_TEST_PENDING`). Official uv docs describe schema compatibility across minor versions and same-minor patch guarantees. | Download official `uv-x86_64-unknown-linux-gnu.tar.gz` for v0.13.5 and verify SHA256 `f68d291c75783122dad58ab77def0e13f3233f358731db5d6d7e8715603b928f`; log `uv --version`. No floating installer/latest. | `CANDIDATE — COMPATIBILITY_TEST_PENDING`; owner confirms pin. |
| LuaJIT | Candidate Ubuntu Noble package `2.1.0+git20231223.c525bcb+dfsg-1ubuntu0.1` | Harness is standalone Lua 5.1-style code, stubbing `cjson.safe`, `resty.http`, and Kong; it calls production handler by `dofile`. Gateway Dockerfile uses Lua `5.1` module path. Ubuntu Noble package index lists this version; LuaJIT upstream documents Lua 5.1 API compatibility. | Harness not executed. Handler-level coverage only, not Kong/OpenResty runtime verification. Test exact candidate with `luajit -v` and the handler test; confirm package availability. | Exact Noble apt package version on `ubuntu-24.04`, relying on signed Ubuntu archive metadata. Never use floating `apt install luajit` without version. | `CANDIDATE — COMPATIBILITY_TEST_PENDING`; not yet a verified runtime pin. |
| OPA | Candidate exact `v1.22.0` | Policy/test import `rego.v1`; official OPA release v1.22.0 dated 2026-10-29 is signed/immutable; Linux amd64 static binary SHA256 `791790254c598a942eb140959bcec9a47f844535a632fd01d11d870ba2a47047`. `rego.v1` is supported since v0.59.0. | Language support is evidenced; actual suite not run on this version (`COMPATIBILITY_TEST_PENDING`). Run exact `opa test` command. | Official v1.22.0 Linux amd64 static binary; verify pinned SHA256 before execution and log `opa version`; no `latest` tag. | `CANDIDATE — COMPATIBILITY_TEST_PENDING`; owner acceptance follows test. |
| Workflow validator | Candidate `actionlint v1.7.12` | Official release lists Linux amd64 archive SHA256 `8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8`. | Workflow now exists; `actionlint` is not installed in this environment and was not run. YAML parsing/static assertions passed; runtime and GitHub semantics remain unverified. | In future TEST, use exact official archive; verify SHA256; run `actionlint -color .github/workflows/ci.yml`. Standalone CLI, not an Action. | `NOT RUN — validator unavailable`; recheck in TEST. |
| GitHub Actions | Minimal set: checkout, setup-node, setup-java, setup-python; no cache/artifact action initially | Each action is required to checkout code or provide an exact project runtime. Official immutable releases and commit patches are listed below. | Action inputs/runtime compatibility reviewed; workflow has not run. | Pin `uses:` to verified 40-character commit SHA, not tag. | Full SHA candidates listed below; must revalidate at COOK. |

Sources: [Ubuntu Noble LuaJIT package](https://packages.ubuntu.com/noble/luajit); [LuaJIT install/API compatibility](https://luajit.org/install.html); [OPA v1.22.0 signed release and asset checksums](https://github.com/open-policy-agent/opa/releases/tag/v1.22.0); [OPA `rego.v1` compatibility](https://www.openpolicyagent.org/projects/regal/rules/imports/use-rego-v1); [uv v0.13.5 release/checksum](https://github.com/astral-sh/uv/releases/tag/0.13.5); [uv lockfile compatibility](https://docs.astral.sh/uv/concepts/resolution/); [actionlint v1.7.12 release/checksums](https://github.com/rhysd/actionlint/releases/tag/v1.7.12). Release/checksum evidence does not substitute for executing tests or validator.

### R2-02 — GitHub Actions pin verification

Only four GitHub Actions are proposed. No cache, artifact-upload, setup-uv, or Lua/OPA setup action is required initially. `actionlint` is a standalone pinned CLI, not an Action. Logs use runner-native output. Tool installs rely on exact versions and official checksum/package verification rather than additional setup actions.

| Action | Purpose | Proposed release | Full commit SHA | Verification source | Status |
| --- | --- | --- | --- | --- | --- |
| `actions/checkout` | Fetch PR snapshot | `v7.0.1` | `3d3c42e5aac5ba805825da76410c181273ba90b1` | [Immutable verified release](https://github.com/actions/checkout/releases); [commit patch containing full SHA](https://github.com/actions/checkout/commit/3d3c42e.patch). | `VERIFIED CANDIDATE`; recheck SHA/provenance at COOK. |
| `actions/setup-node` | Node 26 runtime | `v7.1.0` | `949feb2413d6458794dcd2491c4babbbce0c15c1` | [Immutable verified release](https://github.com/actions/setup-node/releases); [commit patch containing full SHA](https://github.com/actions/setup-node/commit/949feb2.patch). | `VERIFIED CANDIDATE`; verify runner/Node 26 compatibility. |
| `actions/setup-java` | Temurin JDK 21 | `v6.0.1` | `de7274f081f381c8f8158605e0321c36c376e2e6` | [Immutable verified release](https://github.com/actions/setup-java/releases); [commit patch containing full SHA](https://github.com/actions/setup-java/commit/de7274f.patch). | `VERIFIED CANDIDATE`; verify runner/JDK input compatibility. |
| `actions/setup-python` | Python 3.11 | `v6.0.0` | `e797f83bcb11b83ae66e0230d6156d7c80228e7c` | [Verified release history](https://github.com/actions/setup-python/releases); [commit patch containing full SHA](https://github.com/actions/setup-python/commit/e797f83.patch). | `VERIFIED CANDIDATE`; release selected to avoid unnecessary dependency churn; recheck support before COOK. |

These are official-source verified candidate pins, not blanket owner approval. Reconfirm each SHA/release association, action source and runner compatibility immediately before COOK. Any action added later requires its own verified full SHA; never insert a tag or abbreviated hash.

### R2-03 — Required aggregator design

Final full-platform aggregator pseudocode (not executable workflow YAML); Phase 1 uses the narrower `ci-p06-security` name described below:

```text
needs = [node-services, web, document-java, chat-python, gateway-lua, gateway-opa]
if: always()

for each required job in the fixed list:
    if result is missing OR result != "success":
        report job name + result
        exit 1
exit 0
```

The aggregator must declare every required job in `needs`; its only success condition is every listed result exactly `success`. Static review compares the fixed list with workflow jobs and the required-check setting. Job-level `if` on required jobs, zero-leg/conditional matrices, path filters, or `continue-on-error` are prohibited. Optional jobs do not belong in `needs`. Workflow cancellation may cancel the aggregator despite `always()`; a cancelled required check remains non-green and blocks merge. Never use `cancelled()` as a success exception. A missing job/result is never normalized to success.

| Situation | Aggregator behavior | Required-check interpretation |
| --- | --- | --- |
| All required jobs `success` | Runs and exits 0. | Can PASS only if owner has selected this check as required. |
| Any `failure` | Runs under `always()`, reports failed job, exits 1. | FAIL. |
| Any `cancelled` | If scheduled, sees non-success and exits 1; if workflow cancellation prevents completion, aggregator is cancelled. | Not green; merge blocked. |
| Required job `skipped` | Result is `skipped`; exits 1. | FAIL. |
| Job absent from workflow/needs | Static completeness validation rejects design; absent check cannot pass. | Missing required check/configuration error. |
| Workflow never triggered | No aggregator check emitted. | Pending/missing required check, not PASS. |

TEST should validate the result cases with a local pure-logic/workflow validation and prove on a PR that every required job/check is present. Simulated logic does not prove branch protection. GitHub references: [required status check troubleshooting](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks), [skipped workflow behavior](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/skip-workflow-runs), and [manual dispatch](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow). Dispatch is supplementary. Add `merge_group` only if owner confirms merge queue.

## 5. Files and components affected

| Path | Change | Task |
| --- | --- | --- |
| `.github/workflows/ci.yml` | New single workflow with independent jobs, least-privilege permissions, triggers, timeouts, concurrency and fail-safe aggregator. | CI-01–08 |
| `docs/development/ci.md` | Optional local parity/version documentation; not included unless owner explicitly expands file scope. | CI-08 (scope approval required) |
| `scripts/ci/**` | No helper currently required; any named helper path requires separate scope approval before COOK. | Deferred |
| `docs/plans/2026-11-03/ci-platform.md` | This PLAN. | CI-08 |
| `docs/handoffs/2026-11-03-ci-platform.md` | CI-00 stage log and decisions. | CI-09/10 |
| P01–P09 source/tests/manifests/lockfiles | Read-only inputs; no edits authorized by this plan. | None |

Initial product/test scope remains unchanged. If actual CI implementation requires modifying a manifest, test, or helper, stop and request explicit file-scope approval.

## 6. Ordered implementation tasks

| ID | Task | Files | Acceptance criteria | Test command / validation | Rollback | Dependencies | Gates |
| --- | --- | --- | --- | --- | --- | --- | --- |
| CI-01 | Workflow foundation/security: PR and optional dispatch triggers, minimal permissions, concurrency, timeout, no secrets/path filters. | `.github/workflows/ci.yml` | Only `pull_request` runs untrusted PR code; workflow/job permissions `contents: read`; no `pull_request_target`, secrets, deploy, privileged/self-hosted runner. | Verify actionlint v1.7.12 archive SHA256; run `actionlint -color .github/workflows/ci.yml`; inspect events/permissions. | Revert only CI-01 workflow hunk through reviewed PR; no reset/clean. | Owner approves path and Actions policy. | **Before COOK:** verified action SHAs and validator checksum. **Before TEST:** workflow on authorized PR and Actions enabled. |
| CI-02 | Node/TypeScript P01/P02/P07/P09 existing checks. | `.github/workflows/ci.yml` only; source/test/manifests read-only. | Root workspace tests plus explicit Auth/Tenant tests execute; no focused suite hidden by `--if-present`. | `npm ci`; `npm run build`; `npm run typecheck`; `npm test`; `npm exec -- tsx --test --test-concurrency=1 services/auth-service/test/security.integration.test.ts`; `npm exec -- tsx --test --test-concurrency=1 services/tenant-service/test/internal.integration.test.ts`. | Revert Node job only. | Node 26 compatibility confirmed; MongoMemoryServer binary/network handling verified. | TEST requires every command exit 0 with test count evidence. |
| CI-03 | Frontend P05 checks, no Playwright E2E in initial required gate. | `.github/workflows/ci.yml`; `apps/web/**` read-only. | App is independently installed and typecheck/build/Vitest run; no backend secrets. | `npm ci --prefix apps/web`; `npm run typecheck --prefix apps/web`; `npm run build --prefix apps/web`; `npm test --prefix apps/web -- --run`. | Revert frontend job only. | Node 26 confirmed. | TEST all four commands exit 0; E2E remains transparently deferred. |
| CI-04 | Java/Redis P03 test. | `.github/workflows/ci.yml`; `services/document-service/**` read-only. | Java 21 tests pass; Redis test executed and not skipped. | Ephemeral Redis service; `P03_REDIS_PORT` set; `./mvnw -B test` from `services/document-service`; inspect JUnit XML. | Revert Java job only; no service/runtime data persists outside runner. | Java action pin, Redis health check and port verified. | TEST has zero skipped required Redis case. |
| CI-05 | Python Chat P04 with uv lock. | `.github/workflows/ci.yml`; `services/chat-service/**` read-only. | Lock enforced; all present tests run without external credentials. | `uv sync --locked --extra dev`; `uv run pytest`. | Revert Python job only. | Exact uv version/hash and Python pin chosen; setup-python SHA. | TEST locked sync and pytest exit 0. |
| CI-06 | LuaJIT P06 handler regression. | `.github/workflows/ci.yml`; `infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua` and handler read-only. | Harness executes production handler with stubs and assertions; logs runtime; not described as Kong E2E. | `luajit -v`; `luajit infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua`. | Revert Lua job only. | Exact Noble package pin and compatibility test complete; P06 snapshot remote. | TEST harness exits 0 with output and both fail_open settings covered. |
| CI-07 | OPA P06 policy regression. | `.github/workflows/ci.yml`; `infrastructure/gateway/opa/policies/**` read-only. | Pinned OPA accepts `rego.v1`; all policy tests run; no `latest`. | Verify downloaded official binary SHA256, `opa version`, `opa test infrastructure/gateway/opa/policies -v`. | Revert OPA job only. | OPA checksum verified; actual compatibility test pending. | TEST all OPA tests pass; no inference of policy allow rule. |
| CI-08 | Required aggregator. | `.github/workflows/ci.yml` only. | Exact success-only gate for Node/Web/Java/Python/Lua/OPA; failure, cancel, skip, missing or non-trigger is never green. | Validate workflow graph + fixed result table; on PR verify all six jobs and aggregator result. | Revert aggregator change; branch protection changes remain separate owner action. | CI-02–07 exist; target branch/merge queue known. | Required check name is configured only after a real PR run proves it. |
| CI-09 | CI documentation/reporting and handoff. | `docs/plans/2026-11-03/ci-platform.md`; `docs/handoffs/2026-11-03-ci-platform.md`. `docs/development/ci.md` requires separate scope approval. | Documentation describes actual jobs, pins, logs, omissions, deferred P08 and no false test claims. | Compare docs with workflow and run artifacts; `git diff --check`. | Revert only the CI docs commit/hunk; preserve other task entries. | Workflow and test evidence exist. | Before merge: docs and review evidence complete. |
| CI-10 | P06 snapshot and remote test handoff. | Exactly `infrastructure/gateway/README.md`, `infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua`, `infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua`, `infrastructure/gateway/opa/policies/authz_test.rego`; dedicated branch. `.github/workflows/ci.yml` is a separate CI commit. No other product paths. | Snapshot diff contains exactly these four approved P06 paths; PR run SHA equals final reviewed snapshot+CI commit; no P05/other task content. | `git diff --name-status BASE...HEAD`; path-restricted `git diff`; `git rev-parse HEAD`; `git ls-tree -r HEAD -- <paths>`; compare `git hash-object <each worktree file>` with snapshot blob IDs; record Actions `github.sha`. | Close/revert only dedicated branch/PR after review; leave original dirty tree untouched. | Owner selects target base and separately authorizes worktree, commit, push, PR, workflow activation. | No remote operation before explicit approval; tests only on reviewed commit SHA. |

Tasks can be implemented in one workflow file by one CI owner; jobs can be developed independently in planning, but the shared workflow file means they should not be edited in parallel without explicit exclusive ownership/coordination. No multi-agent implementation is authorized here.

## 7. Dependencies and prerequisites

### Required before COOK

1. Owner explicitly approves this DRAFT plan and `.github/workflows/ci.yml` scope.
2. Approve runtime pin granularity. Current candidates are Node `26`, Java `21`, Python `3.11`; these fix major/minor but allow patch roll-forward. If strict patch reproducibility is required, exact patch versions must be selected and verified before COOK.
3. Confirm exact CI tool candidates: uv `0.13.5` plus checksum; LuaJIT Ubuntu Noble package version listed above; OPA `v1.22.0` plus checksum; actionlint `v1.7.12` plus checksum. Runtime compatibility tests remain pending and must execute on the PR snapshot without mutating dependencies.
4. Reconfirm all four full action SHAs and upstream provenance immediately before implementation; no tag/abbreviated SHA in workflow.
5. Owner/admin verifies runner availability, Actions allowlist, fork policy, selected target branch, required-check policy, merge queue and retention. These settings are not inspectable from the sandbox and are mandatory before COOK/TEST activation.
6. Approve the dedicated P06 snapshot procedure and the exact four P06 paths; separately authorize isolated worktree/branch creation, local commit, push/PR and workflow trigger as applicable. Local dirty state is never a CI input.
7. Confirm whether CI-00 COOK will implement Phase 1 only or the complete Phase 1+2 workflow; absent exact Node/Python/JDK patch approval, Phase 2 must remain blocked.
8. Verify exact commands on the isolated snapshot; no tests were run for this PLAN.

### Test infrastructure dependencies

- Node CI may need MongoMemoryServer binary 7.0.24 download/cache for existing suites; cold-download reliability and network allowance must be confirmed. Use synthetic data only.
- P03 requires ephemeral Redis, health readiness, and a non-skipped assertion/report.
- Chat install must use committed `uv.lock`; no external model API key.
- P06 jobs need only the runner tools, not Docker Desktop, Kong service, OPA server, or secrets.
- P08 Compose E2E excluded pending approved P08 plan, disposable data/volume safeguards, runtime cost and cleanup proof.

### R2-04 — GitHub repository governance

Read-only API inspection was attempted with installed `gh`; the GitHub API connection failed from this sandbox (`connectex ... access ... forbidden`). No repository setting has been changed or inferred from the local tree.

| Setting | Verified value | Evidence | Unknown | Owner action |
| --- | --- | --- | --- | --- |
| GitHub Actions enabled | Not verified | No `.github/workflows/` in checkout; this does not show repository Actions policy. Read-only `gh api repos/...` failed at network connection. | Enabled/disabled, policy scope. | Owner/admin inspect repository Settings → Actions before COOK. |
| Allowed actions policy | Not verified | API unavailable. | All actions, selected actions, SHA pin enforcement. | Confirm checkout/setup actions are allowed and whether full-SHA policy is enforced. |
| Visibility | Not verified | API unavailable; local Git remote URL does not establish current visibility. | Public/private/internal. | Owner/admin confirm; keep no secrets regardless. |
| Default branch | Not verified | Local `main` and `Linh` refs do not prove GitHub default branch. | Default branch. | Confirm before creating PR/snapshot. |
| Runner availability | Not verified | GitHub-hosted runner entitlement cannot be read locally. | Ubuntu runner availability, concurrency limits. | Confirm hosted Ubuntu runners available for this repository/account. |
| Branch protection / rulesets | Not verified | No local workflow/settings file; API unavailable. | Protected branches, bypass actors, required check configuration. | Owner/admin configure only after a real PR exposes stable check name. |
| Merge queue | Not verified | API unavailable. | Enabled/disabled and target branch. | If enabled, owner confirms; add `merge_group` trigger before gate. |
| Fork PR policy | Not verified | API unavailable. | Whether fork PRs run Actions and any approval requirements. | Confirm; workflow must use no secrets and read-only token. |
| Billing/minutes | Not verified | Account billing/quota not available from local checkout. | Plan, quota, overage/limits. | Owner checks before enabling required workflow; use timeouts and cancel superseded PR runs. |
| Artifact retention | Not verified | Repo/org settings unavailable. | Maximum/default retention and access. | Keep logs by default; if artifacts are added, set 7-day retention and verify setting. |

### R2-05 — P06 snapshot isolation plan (design only)

P06 source/test changes exist only in the dirty local worktree; SCOUT states remote `origin/Linh` still equals baseline commit and has none of these uncommitted changes. GitHub-hosted CI tests only a commit/ref. Snapshot must be based on the owner-selected protected target. Since `Linh` and `main` differ by 23 commits in the SCOUT baseline, do not silently substitute one for the other.

| P06 source/test path | Current local state per SCOUT | Include in isolated P06 snapshot? | Reason |
| --- | --- | --- | --- |
| `infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua` | Modified tracked | Yes | A01 approved handler behavior. |
| `infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua` | Untracked/new | Yes | A02 Lua regression suite required by CI. |
| `infrastructure/gateway/opa/policies/authz_test.rego` | Modified tracked | Yes | A03 OPA deny regression suite. |
| `infrastructure/gateway/README.md` | Modified tracked | Yes | A04 doc change is part of approved P06 COOK snapshot. |
| `infrastructure/gateway/kong/plugins/opa-authorizer/schema.lua` | No diff reported | No | Confirm unchanged; A01 keeps schema key. |
| `infrastructure/gateway/opa/policies/authz.rego` | No diff reported | No | Confirm unchanged; no allow rule/policy change. |
| `infrastructure/gateway/kong/kong.yml` | No diff reported | No | A05 read-only. |
| `infrastructure/gateway/compose.yaml` | No diff reported | No | A05 read-only. |
| P06 plans/reports/handoffs | Existing/untracked task docs | No for code-test snapshot | Keep in docs review/owner workflow; they are not required to execute P06 regression tests. A separate docs-only path may be included only if owner requires it. |
| `.github/workflows/ci.yml` | Does not exist | Separate commit on same isolated PR branch | CI-00 owns it, not P06 product change; clearly separated commit and reviewed path. |

Proposed sequence (not executed):

1. Owner confirms the protected target/base SHA. Revalidate that the approved P06 edits are based on that target; if not, stop for owner decision/rebase plan rather than mixing histories.
2. Read-only enumerate exact candidate paths with `git status --short -- <paths>`; inspect tracked diffs using `git diff -- <paths>` and untracked `handler_spec.lua` content; verify schema/policy/routes/Compose remain unchanged.
3. After separate approval, create an isolated worktree/branch from the confirmed base (`git worktree add <approved-path> -b <approved-branch> <base-sha>`). Do not operate on the shared dirty `Linh` checkout.
4. Transfer only the four approved P06 paths above (tracked patches plus the single new test file). Do not copy directories, `.worktrees`, `apps/web`, reports from other tasks, `.env`, or test data.
5. In the isolated worktree, inspect `git status --short`, `git diff --name-status <base>`, and path-restricted diff. Confirm the complete change list equals exactly the four P06 paths before staging.
6. Compute source file blobs with `git hash-object <path>` (without `-w`) and, after a reviewed local P06 commit, compare each expected blob with `git rev-parse <snapshot-commit>:<path>` or `git ls-tree`. Record base SHA, commit SHA, names and blob SHAs.
7. Make an isolated P06-only commit only after separate owner authorization. Add the CI workflow as a distinct CI-00 commit on that same branch, also after CI-00 COOK authorization. Verify `git diff --name-status <base>...HEAD` contains only the four P06 paths and `.github/workflows/ci.yml` (plus specifically owner-approved CI docs if any).
8. Push/create/update a PR only after separate owner authorization. Confirm PR head SHA equals the reviewed final commit and Actions run `github.sha` equals that PR SHA. Do not use a `workflow_dispatch` run as a substitute for the PR run.

| Command/action | Classification | Approval |
| --- | --- | --- |
| `git status`, `git diff -- <exact paths>`, `git rev-parse`, `git ls-tree`, `git hash-object` without `-w` | Read-only; may use after baseline confirmation. | No extra mutation approval. |
| `git worktree add`, file transfer into isolated worktree, `git add <exact paths>`, local `git commit` | Changes local Git/worktree state. | Separate owner approval required; no broad staging. |
| `git push`, create/update PR, enable/trigger GitHub Actions | Remote operation/workflow execution. | Separate explicit owner approval required per operation. |
| Change default branch, branch protection, allowed Actions, billing or retention setting | Repository governance mutation. | Owner/admin approval and review required; outside this plan's execution. |

### R2-07 — Phase gates

**Before COOK:** exact owner file scope; runtime pin granularity accepted; uv 0.13.5/LuaJIT/OPA/actionlint candidate versions and checksums verified; full action SHAs rechecked; workflow security reviewed; exact commands/dependencies confirmed; GitHub Actions policy and target branch verified by owner/admin; P06 snapshot steps separately authorized; plan explicitly approved. For Phase 2, exact Node/JDK/Python patch policy must also be approved. Runtime compatibility remains a TEST gate; no runtime test may be represented as passed before it runs.

**Before GitHub TEST:** workflow syntax and event graph validated; no secret or excess permission; snapshot P06-only commit exists on authorized PR ref; Actions are enabled; hosted runner available; workflow run SHA equals reviewed PR SHA; logs preserve command versions, exit codes and test counts. No local dirty state is a valid input.

**Before MERGE:** all required checks PASS; no required job skipped/missing; P06 LuaJIT and OPA tests PASS if P06 is in the merge; P03 Redis test did not skip; independent security REVIEW approves; owner approval recorded; branch protection/rulesets require the stable full-platform aggregator on the selected target branch. Merge queue support is verified if enabled. CI PASS is not review approval.

### R2-08 — Phased rollout

| Phase | Scope | Required-check naming and guard |
| --- | --- | --- |
| Phase 1 — P06 security first | Workflow foundation plus only `gateway-lua` and `gateway-opa`; run on P06-only snapshot PR. | If this phase is temporarily required, call its aggregate `ci-p06-security`; it must not be called `ci-platform-required` or imply P01–P09 coverage. It requires both P06 jobs to succeed. |
| Phase 2 — Existing stack jobs | Add Node/TypeScript, Web, Java/Redis, Python and existing P09 smoke as independently required jobs; expand full aggregator. | Only after all required jobs are present on every PR, require stable `ci-platform-required`, which depends on all phase 1 and phase 2 jobs. Do not leave a P06-only aggregator masquerading as platform-wide PASS. |
| Phase 3 — Governance/integration | Validate actual PR check names and configure branch protection/rulesets/merge queue after owner review. | Settings changes are separate owner/admin action; verify enforcement and bypass policy. |
| Deferred — P08 E2E | Docker Compose sandbox only after P08 plan approval and cleanup/isolation/cost review. | Not a required check in phases 1–3 unless separately planned and approved. |

### Scope expansion gate

Edits to `scripts/ci/**`, manifests/lockfiles, product tests, or `docs/development/ci.md` require exact-path owner approval before work. No current evidence requires such edits.

## 8. Testing and verification strategy

No test or workflow validation has been run in PLAN. All entries below are proposed for the later authorized TEST after CI implementation and a reviewable PR snapshot exist.

| Acceptance criterion | Check | Level |
| --- | --- | --- |
| AC1 — Workflow parses and all jobs are wired | Verify actionlint v1.7.12 checksum; run `actionlint -color .github/workflows/ci.yml`; inspect workflow graph and command list. | Static/manual |
| AC2 — Node and service-local tests execute | `npm ci`, `npm run build`, `npm run typecheck`, `npm test`, explicit Auth/Tenant `tsx --test` commands. Record each exit status and test count. | Unit/integration |
| AC3 — Frontend tests execute | `npm ci --prefix apps/web`; app typecheck/build/Vitest commands. | Unit/build |
| AC4 — Redis test cannot silently skip | P03 `./mvnw -B test` with Redis service and `P03_REDIS_PORT`; inspect JUnit XML and require the Redis test to be executed with no assumption skip. | Integration |
| AC5 — Chat tests use locked dependencies | `uv sync --locked --extra dev`; `uv run pytest`. | Unit/integration |
| AC6 — P06 handler regression passes on both fail_open values | `luajit infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua`; logs show LuaJIT version and test success. | Unit/security |
| AC7 — P06 OPA policy suite passes | `opa version`; `opa test infrastructure/gateway/opa/policies -v`; logs show pinned OPA and all policy tests. | Unit/security |
| AC8 — Required aggregator fails closed | Validate dependency-result behavior for success, failure, cancelled, skipped and missing/unexpected jobs; verify PR run produces stable aggregator check. | Workflow/manual |
| AC9 — Least privilege and no secret exposure | Review workflow events, permissions, `uses` SHAs, secret references, artifact paths and logs. | Security review |
| AC10 — Snapshot is exactly P06 | Compare dedicated PR diff and blob SHAs with approved P06 file list; verify run SHA equals reviewed commit; no unrelated files. | Manual/provenance |
| AC11 — No P08/unsupported functionality gate | Inspect jobs: no Compose E2E; no invented P09 test or endpoint; no product edits. | Static/manual |
| AC12 — Branch protection is set correctly | Owner/admin verifies stable `ci-platform-required` is required on selected protected branch and required jobs cannot be bypassed; if merge queue enabled, validate `merge_group`. | Repository settings/manual |

For Phase 1 only, aggregator pseudocode is `needs = [gateway-lua, gateway-opa]`; run despite their completion states, then exit 0 only if both results are exactly `success`. Its check name is `ci-p06-security`. It is not a platform-wide check and must not satisfy a policy named `ci-platform-required`.

Only actual successful executions may be labeled PASS. Missing runtime, skipped test, or unavailable status must fail the required gate or be reported blocked; never map to success.

## 9. Risks and mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Dirty P05/P06 worktree leaks into a CI commit | Wrong code tested; unrelated task work exposed/overwritten | Dedicated P06-only commit/PR after separate owner approval; verify file list, base diff and blob SHAs; do not stage broad paths. |
| Required aggregator omits or tolerates a job | False green despite missing security suite | Explicit dependency list and exact-success comparison; no skip/path filter/continue-on-error; test canceled/skipped/missing outcomes; owner verifies required check setting. |
| Action tags or runtime versions drift | Supply-chain/reproducibility risk | Full verified action SHA; exact runtime and OPA version; review release provenance/checksum; update only through a reviewed change. |
| LuaJIT version/API mismatch | Handler harness fails or tests a different runtime | Pin only after confirming LuaJIT compatible with Kong Lua 5.1 target; run the real harness and retain version/output. |
| OPA version or Rego syntax mismatch | Policy suite cannot compile or differs from deployed behavior | Pin verified OPA release supporting `rego.v1`; execute actual `opa test`; keep `latest` out. |
| Mongo binary cold download or rate/network failure | Flaky Node CI | Verify binary download policy/cache and timeout; do not treat dependency failure as skipped PASS; no production database. |
| Redis integration silently skips | P03 coverage gap hidden in green job | Provide Redis, set `P03_REDIS_PORT`, inspect test report and explicitly require zero skips for that case. |
| Fork PR restrictions/settings unknown | Jobs or actions unavailable on PRs | Use no secrets and read-only permissions; owner checks fork policy and Actions allowlist before enabling gate. |
| P08 composed stack leaks data or consumes runner minutes | Data/cost risk | Exclude P08 from first merge gate; revisit only after approved P08 plan and isolation/cleanup/billing review. |
| Artifacts contain test credentials or user data | Sensitive data retention | Prefer logs only; artifact allowlist, short retention (candidate 7 days), never env dumps, `.env`, DB files, traces with tokens. |
| GitHub settings and billing are unknown | Gate may not protect intended branch or may incur unexpected cost | Mark `OWNER_VERIFICATION_REQUIRED`; do not claim protection from workflow YAML alone. |

## 10. Acceptance criteria

- [ ] AC1: One final workflow has independent Node, Web, Java/Redis, Python, LuaJIT, OPA jobs and fail-safe `ci-platform-required`; P06-only Phase 1 uses the narrower `ci-p06-security` label.
- [ ] AC2: Every command maps to an existing repository script/test and every required dependency is explicit; no placeholder jobs.
- [ ] AC3: Required jobs run on eligible PRs without path-based skipping; failure/cancelled/skipped/missing cannot pass the aggregator.
- [ ] AC4: Workflow permissions are read-only; no secrets, deploy, privileged container or self-hosted runner.
- [ ] AC5: Runtime versions and actions are immutable/verified before COOK; all unresolved pins block COOK, not replaced with guessed values.
- [ ] AC6: P06 tests execute only on the exact approved snapshot represented by a separately authorized PR ref; no unrelated dirty files included.
- [ ] AC7: P08 Compose E2E remains out of initial merge gate; P09 remains limited to actual existing smoke coverage.
- [ ] AC8: Security TEST evidence, independent REVIEW, branch protection and owner settings gates are documented separately; CI green is not Security REVIEW approval.
- [ ] AC9: Plan remains DRAFT until owner approval; no workflow/test/source/settings changes occur in PLAN.

## 11. Rollback or recovery

- Workflow rollback: revert only the reviewed `.github/workflows/ci.yml` change in a new owner-authorized PR/commit; do not reset or clean the shared branch/worktree. Keep the prior workflow version in Git history for recovery.
- If the workflow blocks merges unexpectedly, owner may temporarily remove/disable the required check only through a separately approved repository-settings decision, with a recorded compensating review. Do not weaken aggregator semantics or turn security jobs optional as an automatic workaround.
- Runtime pin rollback: update only the relevant pin in a reviewed change after reproducing the regression; preserve the last known passing version and logs. Do not fall back to `latest`.
- Snapshot rollback: close/revert the dedicated P06-only PR/commit without touching local P05/P06 work or other task files. Revalidate file paths and blob hashes before any revert.
- CI does not mutate production or persistent service data. P08 is excluded; any future integration job must use ephemeral runner resources and a separately reviewed teardown plan.
- A rollback that would make a required security check green without running it is not acceptable; gate removal/waiver requires explicit owner decision and must be reported as a protection gap.

## 12. Completion checklist

- [ ] Owner approves this plan and exact workflow scope; status updated only by owner-authorized stage action.
- [ ] Runtime versions, including LuaJIT/uv, are finalized and tested.
- [ ] OPA version/checksum and `rego.v1` compatibility verified.
- [ ] All third-party actions have verified full commit SHA pins.
- [ ] P06 snapshot is isolated, reviewed, and separately authorized for remote PR/CI execution.
- [ ] Workflow syntax and all required jobs/commands are verified in a real PR run.
- [ ] P06 Lua and OPA security tests PASS; other required jobs PASS; no required test is skipped.
- [ ] Owner confirms Actions policy, target branch, required check, fork policy, merge queue and billing.
- [ ] Independent `$review` decision recorded; CI PASS is not REVIEW approval.
- [ ] Handoff updated and remaining risks/decisions recorded.

## Decisions needed from project owner

1. Approve or revise initial workflow ownership limited to `.github/workflows/ci.yml` and CI docs/handoff.
2. Confirm Node 26, Python 3.11, Java 21, exact uv and LuaJIT pins; accept OPA v1.22.0 only after revalidation.
3. Approve the dedicated P06-only snapshot commit/branch/PR and CI trigger separately; no such remote operation is authorized by this plan.
4. Confirm target protected branch (`Linh`, `main`, or both), required check name, merge queue use, fork PR policy, allowed Actions, billing and artifact retention.
5. Confirm whether frontend Playwright should remain non-required initially (recommended) and whether P08 integration remains deferred (recommended).

**Prior conclusion (PLAN R2):** `PLAN_R2_READY_FOR_APPROVAL` — retained as stage history; superseded by the PLAN R3 conclusion below.

## PLAN R3 — Approval gate closure

**Stage:** `PLAN R3` / `APPROVAL_GATE_CLOSURE_ONLY`  
**Status:** `DRAFT`  
**Git baseline:** branch `Linh`, HEAD `6619a1d444a39ca8099f2b99e54a6ea37339192a` (matches requested baseline). Read-only Git commands used per-command `safe.directory` because this sandbox user does not own the checkout. No persistent Git configuration change. `git diff --check` returned 0. Working tree was already dirty; only this plan and its CI handoff are edited by this PLAN R3.

### R3-01 — P05 frontend forensic check

The two paths identified by the PLAN R2 handoff and SCOUT/P05 reports are:

| Path | Current status | HEAD/index/worktree blob | P05 isolated worktree | Finding |
|---|---|---|---|---|
| `apps/web/src/app/App.test.tsx` | Not modified in main checkout | HEAD `810d3e125254cae931f585e9866b60f0fa6562e2`; index and worktree hashes equal HEAD | P05 branch commit `3d9ace6` and worktree blob `2464a54aa05e0994b698d8a7e1792793fb819dfb` | P05 test change exists on the isolated P05 branch; exact initial dirty blob was not recorded. |
| `apps/web/src/features/student/pages/StudentDocumentsPage.tsx` | Not modified in main checkout | HEAD `504adfa188feb7e46a0f14ec92b63e4ca1caa3f7`; index and worktree hashes equal HEAD | P05 branch commit `3d9ace6` and worktree blob `cc67e79f1f6aabb676aef714646697f1b666f147` | P05 source change exists on the isolated P05 branch; exact initial dirty blob was not recorded. |

Evidence: saved SCOUT and P06 TEST reports recorded both paths modified; the P05 COOK R3 report describes the `App.test.tsx` change and the prior `StudentDocumentsPage.tsx` change. The current `Linh` tree has both files byte-for-byte equal to its HEAD/index blobs. The isolated `ai/p05-frontend-r3` branch at `3d9ace60300733a500e0c35016b1377706e2fcff` has distinct blobs for both and its worktree matches its commit. This proves the current main checkout does not contain those dirty deltas and a P05 copy exists in its separate worktree/commit; because no pre-transition hashes were recorded, it does **not** prove exactly how the previously observed main-worktree edits were moved or cleared. No data loss is proven, but the transition remains unexplained. Mark `GIT_INTEGRITY_REVIEW_REQUIRED`. Do not restore, overwrite, stage, transfer, or propose branch/worktree actions that could affect either path until the owner/P05 owner closes this review.

### R3-02 — Phase 1 runtime matrix

No runtime was installed and no test was run in PLAN R3. `candidate` means a source-supported pin proposal, not a tested/approved version.

| Runtime | Proposed version | Evidence | Compatibility | Installation method | Verification command | Status |
|---|---|---|---|---|---|---|
| GitHub-hosted runner | `ubuntu-24.04` | Existing plan selects GitHub-hosted ephemeral Linux runners; P06 tests need Linux LuaJIT/OPA CLIs. | Runner entitlement and actual job run unknown. | `runs-on: ubuntu-24.04`; hosted image is maintained by GitHub and not content-digest pinned. | Record `ImageOS`/`ImageVersion`; run both actual test commands on the P06 PR SHA. | Candidate; owner confirms hosted-runner availability. |
| LuaJIT | Ubuntu Noble package `2.1.0+git20231223.c525bcb+dfsg-1ubuntu0.1` | Ubuntu Noble package index lists candidate; LuaJIT documents Lua 5.1 API compatibility. Harness stubs `cjson.safe`, `resty.http`, and `kong`, then loads production handler via `dofile`. | Handler-level only, not Kong/OpenResty integration. Exact package availability and the real harness remain `COMPATIBILITY_TEST_PENDING`. | Install exact package from Ubuntu signed archive metadata on `ubuntu-24.04`; fail if exact version unavailable; never use floating `apt install luajit`. | `luajit -v`; `luajit infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua` | Candidate; not tested. |
| OPA | `v1.22.0` | Policy and test use `import rego.v1`; official OPA release supports the language (compatibility introduced in v0.59.0). Plan R2 records official Linux amd64 static asset SHA256 `791790254c598a942eb140959bcec9a47f844535a632fd01d11d870ba2a47047`. | Language compatibility supported by release evidence; repository test suite on this exact binary is `COMPATIBILITY_TEST_PENDING`. | Download exact official release asset in CI and verify SHA256 against reviewed constant before execution; no `latest`. | `sha256sum --check`; `opa version`; `opa test infrastructure/gateway/opa/policies -v` | Candidate; not tested. |
| Workflow validator | `actionlint v1.7.12` | Official release asset SHA256 recorded in R2: `8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8`. | Phase 1 workflow exists; `actionlint` was not available on PATH, so validation remains pending. | Exact official Linux amd64 asset plus checksum verification. | `actionlint -color .github/workflows/ci.yml` | `NOT RUN — validator unavailable`; future TEST gate. |

Phase 1 has no need for setup-node/java/python, setup-uv, cache, or artifact Actions. No apt/checksum result or hosted-runner test is claimed PASS. Ubuntu package exact-version availability may change; a missing package is a fail-closed CI setup failure requiring an owner-reviewed pin update, not a floating fallback.

### R3-03 — Action pin verification

| Action | Full SHA | Official source | Immutable reference verified? | Needed for Phase 1? | Status |
|---|---|---|---|---|---|
| `actions/checkout` v7.0.1 | `3d3c42e5aac5ba805825da76410c181273ba90b1` | [Official commit page](https://github.com/actions/checkout/commit/3d3c42e5aac5ba805825da76410c181273ba90b1) identifies the v7.0.1 release-preparation commit. | Yes — full commit SHA is immutable; verify release association again at COOK. | Yes; only Action needed to fetch the tested PR snapshot. | Verified candidate; revalidate before COOK. |
| `actions/setup-node` v7.1.0 | `949feb2413d6458794dcd2491c4babbbce0c15c1` | Official release/commit sources listed in R2. | Candidate verified in R2; not needed in Phase 1. | No — Phase 2 only. | Non-blocking for Phase 1; revalidate in Phase 2. |
| `actions/setup-java` v6.0.1 | `de7274f081f381c8f8158605e0321c36c376e2e6` | Official release/commit sources listed in R2. | Candidate verified in R2; not needed in Phase 1. | No — Phase 2 only. | Non-blocking for Phase 1; revalidate in Phase 2. |
| `actions/setup-python` v6.0.0 | `e797f83bcb11b83ae66e0230d6156d7c80228e7c` | Official release/commit sources listed in R2. | Candidate verified in R2; not needed in Phase 1. | No — Phase 2 only. | Non-blocking for Phase 1; revalidate in Phase 2. |

Phase 1 must not add third-party Actions for runtime setup, cache, or artifacts without separate pin verification and scope review. A SHA pin prevents a moving ref but does not by itself establish that an action is safe.

### R3-04 — GitHub governance evidence

| Setting | Evidence | Verified now? | Owner verification required? | Blocks Phase 1 COOK? |
|---|---|---:|---:|---:|
| Repository visibility/default branch | Prior owner-supplied inspection: public, default `main`. No live settings API/page could be read in this R3 environment. | No | Yes, before PR/merge gate configuration. | No, not for writing local workflow. |
| Ruleset `Protect main` | Prior evidence at [ruleset 25712741](https://github.com/doandinhlinh25/thanh-tam-tam-linh/rules/25712741): active, requires one approval, no required status checks at that observation time. Direct page fetch currently unavailable; this is historical evidence, not current verification. | No | Yes | No, but blocks asserting protection. |
| Branch rules for `Linh` | Prior GitHub API inspection returned 403. | No | Yes | No for COOK; yes before relying on branch enforcement. |
| Actions enabled/allowlist, runner availability, billing/quota, retention, fork PR policy, merge queue | Not exposed by local source; not reverified via live GitHub. | No | Yes | Runner availability blocks real CI TEST; policy/check settings block required-check enforcement. |

Do not conflate workflow definition (repository file), permission to run Actions (repository/organization settings), required-check enforcement (ruleset/branch rule), review requirement, or eligibility to run a PR workflow. No settings are changed by this plan.

### R3-05 — P06 snapshot and CI order

The exact four P06 snapshot paths remain:

1. `infrastructure/gateway/README.md`
2. `infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua`
3. `infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua`
4. `infrastructure/gateway/opa/policies/authz_test.rego`

Expected unchanged/excluded: `schema.lua`, `authz.rego`, `kong.yml`, `compose.yaml`, every P05 path and every other P01–P09 file. P06 documentation reports/handoff are not part of this test-code snapshot.

After `GIT_INTEGRITY_REVIEW_REQUIRED` is closed and explicit owner authorization is recorded, the proposed sequence is: (1) choose and record an exact base commit; (2) create an isolated branch/worktree from that base; (3) transfer only the four approved P06 paths; (4) inspect `git status --short`, `git diff --name-status`, and per-path `git hash-object` against the reviewed source blobs; (5) confirm no P05/other paths and inspect the full diff; (6) create an isolated P06 snapshot commit only if separately approved; (7) add `.github/workflows/ci.yml` in a distinct CI-00 commit on that same authorized PR branch so the workflow is present in the PR ref; (8) push/open PR only after separate approval; (9) confirm the Actions run event/ref and `github.sha` equal the intended snapshot commit. GitHub-hosted Actions cannot test dirty local files or a workflow not present in the triggered ref. No step was executed here.

### R3-06 — Phase 1 aggregator validation

The `ci-p06-security` job depends on exactly `gateway-lua` and `gateway-opa`, and its only passing condition is both results equal literal `success`:

```text
needs = [gateway-lua, gateway-opa]
if: always()
for each required result:
    if result is missing OR result != "success": report result; exit 1
exit 0
```

| Lua job | OPA job | Aggregator outcome |
|---|---|---|
| success | success | May PASS; both actual test commands must have run and returned 0. |
| failure | success | FAIL |
| success | failure | FAIL |
| cancelled | success / cancelled | FAIL or aggregate check remains cancelled/non-green |
| skipped | success | FAIL |
| success | skipped | FAIL |
| missing/unreported | any | No PASS; aggregator fails if it runs, otherwise required check remains absent/non-green |
| workflow not triggered / PR workflow unavailable | — | No aggregate success; owner must not treat missing check as green |

Use `needs` for both fixed required jobs and `if: always()` on the aggregator. Do not set `continue-on-error`, job-level conditional skip, path filters, optional matrices, or a success exception for cancellation. Workflow-level cancellation may prevent the aggregator from running; this is not a pass. TEST must exercise success/failure/cancelled/skipped/missing cases (using a safe workflow test mechanism or controlled PR runs) and verify the actual check name/ref in GitHub. Phase 1 result wording is “P06 LuaJIT/OPA checks passed”, never “P01–P09 passed”.

### R3-07 — Approval gates

| Gate ID | Requirement | Evidence | Current status | Owner action |
|---|---|---|---|---|
| C1 — before Phase 1 COOK | Close frontend integrity review; approve exact Phase 1 workflow/doc whitelist; select LuaJIT/OPA pins and runner; approve checkout pin; keep permissions read-only/no secrets/no path filters; plan remains DRAFT until explicit approval. | This plan and R3 read-only Git evidence; runtime tests still pending. | **BLOCKED** by `GIT_INTEGRITY_REVIEW_REQUIRED`; runtime candidates need owner selection. | Resolve frontend file transition with P05 owner; confirm runtime candidates; approve plan/status and whitelist. |
| T1 — before real CI TEST | Workflow syntax validated; exact four-file P06 snapshot present in authorized PR ref; actions allowed and hosted runner available; run commit SHA verified; logs/exit codes retained. | No workflow or CI run exists. | Not ready. | Separately authorize local isolated snapshot/commit and remote push/PR/trigger; verify GitHub settings. |
| M1 — before merge | Required `ci-p06-security` status is configured on chosen protected target; both tests PASS on exact PR SHA; no required job skipped/missing; independent security review and owner approval; no unresolved critical finding. | Historical ruleset evidence only; no current check config or test results. | Not ready. | Verify current ruleset/branch rule and approve merge separately. |

Phase 2 is not a dependency for Phase 1 COOK or P06-only acceptance. Phase 2 jobs and `ci-platform-required` remain separate future scope; P08 E2E remains deferred.

### R3-08 — Phase 1 COOK whitelist and acceptance

**Proposed COOK whitelist:**

- `.github/workflows/ci.yml` — single workflow file, Phase 1 only: `pull_request` (and optionally a non-required `workflow_dispatch` only if owner selects it), jobs `gateway-lua`, `gateway-opa`, `ci-p06-security`; `ubuntu-24.04`; `contents: read`; pinned checkout SHA; exact runtime versions/checksum checks; explicit timeouts; no secrets, write permissions, path filters, self-hosted/privileged runner, cache/artifact action, or product edits.
- `docs/plans/2026-11-03/ci-platform.md` and `docs/handoffs/2026-11-03-ci-platform.md` — CI-00 implementation/status evidence only.

No helper script is justified: existing Lua test is directly invocable and OPA CLI directly runs the current policy test directory. Any added path requires separate scope approval. Product files, tests, manifests, locks, P05 files, GitHub settings and all other workflow paths are excluded.

Measurable acceptance: (a) actionlint exits 0 on the workflow; (b) LuaJIT version is logged and handler harness exits 0; (c) OPA version/checksum is verified and `opa test ... -v` exits 0; (d) `ci-p06-security` reports success only when both jobs report success; (e) each job records the tested SHA/ref; (f) no excluded paths appear in the implementation diff; (g) permissions and triggers match the approved scope. These are future gates, not results from PLAN R3.

Rollback: owner-approved PR reverting only `.github/workflows/ci.yml` and CI-00 documentation hunks, preserving unrelated files/history. Never reset/clean shared work. If workflow configuration would incorrectly green a required security check, stop and disable/withdraw the workflow only through an owner-approved change; do not weaken tests or aggregator. Stop before any Git transfer/branch action while the P05 integrity issue remains open, or if source blobs differ from the reviewed snapshot, a checksum/pin cannot be verified, or a required GitHub setting is unavailable.

### R3 conclusion and decisions

**PLAN R3 conclusion at that stage: `PLAN_R3_BLOCKED`.** The technical design was ready for owner review, while Phase 1 COOK was not then cleared because the P05 transition required review, runtime compatibility had not been executed, and GitHub settings were unverified. At that point the plan remained `DRAFT`; the owner approval dated 2026-11-09 below supersedes that stage decision for Phase 1 workflow/docs implementation only.

Owner decisions/actions: (1) have P05 owner explain/reconcile the two frontend paths without this task restoring or overwriting them; (2) select/accept the exact LuaJIT and OPA candidate pins and GitHub-hosted runner; (3) confirm checkout action pin and Actions allowlist; (4) verify current Actions, ruleset, target branch, required-check name, runner availability, fork/merge-queue/billing/retention settings; (5) separately authorize a P06-only isolated snapshot, commit, push/PR and CI trigger after integrity review; (6) explicitly approve the Phase 1 whitelist and change plan status to `APPROVED` before COOK. No tests ran, no Git remote was queried/changed, and no branch/worktree or GitHub setting was modified in PLAN R3.

### Owner approval and COOK Phase 1 decision — 2026-11-09

The project owner approved the limited Phase 1 scope in the current COOK request. This decision supersedes the earlier PLAN R3 stop for the workflow/docs implementation only; it does not authorize changes to P05/P06 code, P06 snapshot Git operations, remote actions, CI execution, or Phase 2.

- **Phase 1:** `APPROVED — PHASE 1 ONLY`; scope is `.github/workflows/ci.yml`, `gateway-lua`, `gateway-opa`, `ci-p06-security`, and the explicitly whitelisted CI plan/handoff/report files.
- **Phase 2:** `DRAFT`; Node, frontend, Java/Redis, Python and `ci-platform-required` are not approved by this decision.
- **P05 integrity:** `GIT_INTEGRITY_REVIEW_REQUIRED` remains. No Git operation or file edit involving the two P05 frontend paths is permitted. The workflow/docs implementation is confined to its own whitelist.
- **Pre-COOK inputs:** Ubuntu 24.04 hosted runner candidate; LuaJIT Noble package exact version and checksum; OPA v1.22.0 Linux amd64 static asset and checksum; checkout full commit SHA. Static/runtime compatibility is not established by the pins and remains for TEST.
- **Current branch/HEAD at implementation:** branch name `Linhbtvn`; HEAD `6619a1d444a39ca8099f2b99e54a6ea37339192a` matches the referenced baseline. No branch switch is performed.
- **Remaining separate gates:** TEST requires the exact P06 snapshot on an authorized PR ref, an available GitHub-hosted runner, and owner-confirmed Actions policy. Merge requires passing jobs, a configured required check, independent security REVIEW, and owner approval.
