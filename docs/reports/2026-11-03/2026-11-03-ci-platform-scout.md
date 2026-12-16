# CI Platform — SCOUT — 2026-11-03

**Task:** `2026-11-03-ci-platform`  
**Stage/mode:** `SCOUT` / `READ_ONLY_SOURCE`  
**Priority:** `P0-INFRA`  
**Status:** `DONE — NO WORKFLOW OR PRODUCT FILES CHANGED`

## 1. Request and scope

Survey the actual repository and existing P01–P09 tests to propose a centralized, secure GitHub Actions CI design, with an early path to run P06's LuaJIT and OPA regression tests on GitHub-hosted runners. This SCOUT is read-only apart from this report and the CI task handoff. No workflow, source, test, manifest, configuration, Git branch, GitHub setting, or remote was changed. No test was executed.

V4 is present at `docs/prompts/ai01/linh/Thanh-Tam-Bo-Prompt-Nhieu-AI-R0-R1-v1.1/thanh-tam-bo-prompt-multi-ai-v1.1/reference/Thanh-Tam-Tai-Lieu-Tong-Hop-BRD-Kien-Truc-V4.md`. It labels design requirements as AS-IS/TO-BE/MVP/DECISION and warns not to treat TO-BE as implemented functionality. CI should therefore test checked-in implementations and approved regression suites only, not infer readiness from V4.

## 2. Git baseline, provenance, and worktree preservation

### Main checkout and remote refs

- Main checkout: branch `Linh`, HEAD `6619a1d444a39ca8099f2b99e54a6ea37339192a`.
- `git status --short --branch`: dirty before SCOUT. Tracked changes include `apps/web/src/app/App.test.tsx`, `apps/web/src/features/student/pages/StudentDocumentsPage.tsx`, `docs/documents/assignments/02-platform-saas-Duy-Tam.md`, and P06 `infrastructure/gateway/README.md`, `handler.lua`, `authz_test.rego`; untracked include `apps/web/test-results/`, the P06 handler test directory, many P05/P06/P09 artifacts, and `.worktrees/`. These are existing owner/agent work; none was altered.
- Staged diff was empty (status shows only unstaged changes and untracked files). `git diff --check`: exit 0.
- Local branch refs: `Linh` equals cached `origin/Linh`; local `main` equals cached `origin/main` at `8aaceec1c4d4958e69536c622ad78dc58825ad29`. Read-only `git ls-remote origin refs/heads/Linh refs/heads/main` succeeded and confirmed live remote refs still equal those commits.
- `Linh` is 23 commits ahead and 0 behind `main` by local graph (`git rev-list --left-right --count main...Linh` => `0 23`). `main` is not the same integration state as `Linh`.
- `Linh` currently has 0/0 divergence from live `origin/Linh`, but **P05/P06 working-tree changes are not on that remote ref**. A GitHub-hosted run cannot see these local dirty changes; the exact P06 COOK snapshot must first exist on a remote branch/PR commit through a separately authorized operation.

### Task/integration provenance (current local graph, not a claim about unobserved task files)

| Task | Current evidence in local branches/worktrees | CI relevance / status |
| --- | --- | --- |
| P01 Auth | Integration commit `a3ae98f` is an ancestor of `Linh`; source worktree branch `ai/linh/p01-auth-cook` at `077e3ce` is a separate ref, not that same commit. P01 report records scoped tests and review approval on its isolated worktree. | Integrated locally into `Linh`; Auth-local security test is not discovered by root workspace test scripts. Current remote `Linh` matches local HEAD. |
| P02 Tenant | Integration commit `19cdf7e` is an ancestor of `Linh`; source branch `ai/p02-tenant-r0` at `6275d03` is a separate ref. P02 test/review reports show focused and platform tests. | Integrated locally into `Linh`; still needs combined Auth/Tenant/Document checks owned by P08. |
| P03 Document | P03 source commit `092f5a0` is an ancestor of `Linh`; current HEAD is the local integration result `6619a1d`. P03 reports record 34/34 Java tests including Redis when configured, Node build/typecheck, and E2E not run. | Integrated locally into `Linh`; Java test needs Redis configured to avoid assumption-skip. |
| P04 Chat | Integration commit `c60e189` is an ancestor of `Linh`; source branch `ai/p04-chat-r0-from-Linh` at `866537a` is a separate ref. P04 TEST/REVIEW artifacts exist. | Integrated locally into `Linh`; no live external LLM/provider is required by inspected test fixtures. |
| P05 Frontend | Isolated branch `ai/p05-frontend-r3` at `3d9ace6` is not an ancestor of `Linh`; main checkout has unstaged edits in App test and Student Documents page. P05 R3 report records 30 unit tests and typecheck/build PASS, E2E blocked by missing Chromium. | Not represented by the P05 branch commit in current `Linh`; dirty checkout changes are not on remote. Keep frontend CI separate from Node workspaces. |
| P06 Gateway | Handler, README and Rego tests are unstaged; new Lua test is untracked. P06 R2 report says `BLOCKED_FOR_MERGE`; no Lua/OPA tests have run. | P06 source/test snapshot is local-only and not in remote `Linh`; exact hosted test requires an owner-authorized commit/PR ref first. |
| P07 Shared | `066baea` and integration commit `53b84c9` are ancestors of `Linh`; `origin/main` includes P07. P07 test/review-3 artifacts record PASS/APPROVE. | Integrated into both current `main` and `Linh` histories. |
| P08 Sandbox | Existing sandbox scripts/Compose and `test/sandbox-config.test.js`; current P08 plan `docs/plans/2026-11-03/p08-sandbox.md` is untracked and `DRAFT`. No P08 handoff found. | Existing integration capabilities are not equivalent to completed P08 coverage; E2E still needs plan approval and isolated Docker dependencies. |
| P09 Skeletons | `docs/reports/2026-11-03/2026-11-03-p09-skeletons-scout.md` recommends NO-OP; no service-specific feature change identified. | No independent P09 implementation test suite; health smoke coverage comes through root service tests. |

`git worktree list` shows dedicated branches/worktrees for P01–P05/P07 and multiple integration experiments. Read-only `git status` on those worktrees found the current task worktrees mostly clean; a few contain only untracked reports/plans/handoffs (notably P02/P03/P04/P07 integration worktrees). The dirty main `Linh` checkout and all pre-existing worktree artifacts were preserved. No status result from another worktree is attributed to this CI task.

## 3. CI currently in the repository

- There is **no `.github/workflows/` directory**, hence no checked-in GitHub Actions workflow, reusable workflow, or existing CI status check configuration.
- `.github/` contains `.github/modernize/java-upgrade/**`; it is Java modernization planning/hooks, not GitHub Actions.
- Root Node workspace manifest: `package.json`; `package-lock.json` has lockfile version 3. Workspaces are `packages/*` and `services/*`; `apps/web` is deliberately outside root workspaces and has its own `package.json` and lockfile (also lockfile version 3).
- Root scripts: `npm run build`, `npm run typecheck`, `npm test`, `npm run test:platform`, `npm run sandbox:check`, `npm run sandbox:smoke`, and sandbox lifecycle scripts. `npm test` builds, runs `node --test test/*.test.js`, runs workspace tests with `--if-present`, then `test:platform`.
- Only `packages/common` and `packages/http` define workspace `test` scripts. Auth/Tenant define `build` and `typecheck` but no package `test` script; their service-local test files are therefore not included by `npm run test --workspaces --if-present`. `test:platform` has broad Auth/Tenant integration coverage but does not replace direct Auth/Tenant service-local regression suites.
- CI task-specific tests were not run in SCOUT. Historical PASS values below are sourced from prior task artifacts and are not a fresh CI baseline.

## 4. P01–P09 test inventory

| Task | Runtime/build and actual tests/commands | External dependencies / secret exposure | Hosted-runner feasibility and readiness |
| --- | --- | --- | --- |
| **P01 Auth** | Node/TypeScript, root npm workspace. Build/typecheck: `npm run build --workspace @saas/auth-service`, `npm run typecheck --workspace @saas/auth-service`. Local test: `services/auth-service/test/security.integration.test.ts` (8 tests per P01 report; the test file is not a workspace test script). Combined: `npm run test:platform` (11 cases in prior report). Candidate CI invocation for direct test: `npm exec -- tsx --test --test-concurrency=1 services/auth-service/test/security.integration.test.ts`. | `MongoMemoryReplSet` replica set, binary version 7.0.24; cold binary download/cache is a known CI reliability risk. SMTP is local fake in platform suite. Test credentials are synthetic; no production secret required. | High feasibility on Ubuntu hosted runner with Node and deterministic Mongo binary availability. Complexity medium. Do not silently rely on unbounded cold download. Historical report: direct 8/8 and platform 11/11 PASS on isolated task worktree. |
| **P02 Tenant** | Node/TypeScript. Build/typecheck: tenant workspace scripts. Local `services/tenant-service/test/internal.integration.test.ts` (5 HTTP tests in prior report), plus `npm run test:platform` (11 Auth/Tenant platform cases). Candidate direct CI command: `npm exec -- tsx --test --test-concurrency=1 services/tenant-service/test/internal.integration.test.ts`. | Disposable MongoDB replica set 7.0.24 and local temp directory. Test stubs Auth identity; no real Auth/service credential boundary. No production secret. | High feasibility, same cold Mongo binary concern. Complexity medium. Historical focused 5/5, platform 11/11, build/typecheck PASS; combined cross-service authorization remains P08. |
| **P03 Document** | Java 21 / Spring Boot, Maven Wrapper (`services/document-service/mvnw`; wrapper pins Maven 3.9.11, Dockerfile build image says Maven 3.9.9). `./mvnw -B test` in service directory. 7 Java test files; 34 total tests in latest remediation report. | One Redis integration case uses real loopback Redis only when `P03_REDIS_PORT` is set; otherwise JUnit assumption skips it. CI must provide an isolated Redis service and set this variable. Other Redis/S3 paths mostly mock; no AWS credentials needed. | High feasibility on Ubuntu with Temurin 21 and Redis service container. Complexity medium. Pin wrapper and service image versions consistently; make Redis test non-skipped in required CI. Prior report: 34/34, 0 skipped with Redis; do not infer it runs without Redis. |
| **P04 Chat** | Python `>=3.11`; `services/chat-service/pyproject.toml`, `uv.lock`, pytest/pytest-asyncio; 18 test files under `tests/unit`, `integration`, `contract`, `evaluation`. Candidate install/run: `uv sync --locked --extra dev`, then `uv run pytest`. | Inspected tests use FastAPI `ASGITransport`, `httpx.MockTransport`, fake providers and an ephemeral loopback HTTP server. `test_postgres_repository.py` is a placeholder; no test fixture currently requires a live Postgres/Redis/S3/LLM. Do not provide an LLM API key. | High feasibility with Python 3.11+ and pinned uv/locked dependencies. Complexity low-medium. Verify final exact command on the committed snapshot before declaring CI green. Prior P04 test artifacts record passes for tested scopes; no real Document/LLM integration proof. |
| **P05 Frontend** | React/Vite/TypeScript, own app `package-lock.json`. `npm ci --prefix apps/web`; `npm run typecheck --prefix apps/web`; `npm run build --prefix apps/web`; `npm test --prefix apps/web -- --run`. Vitest. E2E: `npm run test:e2e --prefix apps/web` (Playwright). | Unit tests use jsdom/Testing Library; no backend or secret required for current demo behavior. E2E requires Chromium browser install. | Unit/build high feasibility. E2E feasible on Ubuntu hosted runner after browser install, but slower and network/cache dependent. Historical P05 R3: 30 unit tests and build/typecheck PASS; E2E blocked in Windows environment for absent Chromium. Current root checkout has uncommitted P05 source/test edits. |
| **P06 Gateway** | Lua/LuaJIT standalone handler harness: `luajit infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua`. OPA: `opa test infrastructure/gateway/opa/policies -v`. No framework or live Kong/OPA service is required by these tests. Handler test stubs `cjson.safe`, `resty.http`, and Kong APIs; it executes production `handler.lua` with `dofile`. | Lua 5.1-compatible API surface; plugin copied into Kong's `/usr/local/share/lua/5.1` path and `.env.example` names `kong:3.10`. Rego files import `rego.v1`; `.env.example` uses mutable `openpolicyagent/opa:latest`, so exact OPA compatibility is not pinned. No secrets/services needed for unit tests. | Very high hosted-runner feasibility once versions are pinned/verified. Complexity low. Use LuaJIT compatible with Kong's Lua 5.1 plugin runtime, and a precise OPA release verified by `opa test`; no Docker Desktop needed. Existing test suite has not run (`BLOCKED_FOR_MERGE`). CI only sees P06 after an authorized branch/PR commit; current source/test are uncommitted locally. |
| **P07 Shared** | Node built-in test runner; workspace commands for `@saas/common` and `@saas/http`; root npm lock. `npm run build`, `npm run typecheck`, `node --test packages/common/test/contracts.test.js packages/http/test/http.test.js`. | No DB, Redis, S3, Docker, external credentials. | Very high feasibility, low complexity. Prior P07 report: common 4/4 and combined 5/5, builds/typechecks PASS; root platform integration was intentionally not run in that task. |
| **P08 Sandbox** | Node scripts and Docker Compose: `npm run sandbox:check`; integration via `npm run sandbox:smoke` and `npm run sandbox:upload-e2e`. Existing root `test/sandbox-config.test.js` covers static isolation/config and generated env behavior. P08 current plan is `DRAFT` and identifies unresolved fixture, cross-tenant, S3 pagination, and Redis snapshot coverage. | Full local Compose stack includes Auth, Tenant, Document, Mongo replica set, PostgreSQL, Redis, MinIO/S3. Uses generated disposable sandbox secrets/data; no production provider credential should be supplied. E2E writes state to isolated test services and `.test-data`; cleanup/volume behavior must be reviewed. | Feasible on ephemeral Ubuntu GitHub-hosted runner with Docker Compose once P08 plan is approved and fixtures/cleanup are validated. Highest complexity/cost. Do not make this an unconditional required check until P08 scope and teardown are settled. No P08 E2E PASS claimed. |
| **P09 Skeletons** | Node/TypeScript service workspaces; root build/typecheck and `node --test test/services.test.js` (also included in `npm test`). Current scout recommends NO-OP; identity/billing/notification are health skeletons. | No external DB/provider in health smoke. Local service ports are ephemeral/loopback in tests. | High feasibility, low complexity; no independent P09 code/test package to gate. Include existing service health smoke under Node job; do not invent readiness/liveness tests or endpoints. |

### Root-test coverage caveat

`npm test` is the available umbrella for Node workspaces, root smoke/config/contracts, and `test:platform`, but it does not invoke the service-local Auth and Tenant `test/*.test.ts` files because those workspaces lack `test` scripts. The CI plan should invoke them explicitly without editing shared package scripts in the first workflow. Root `npm test` starts a disposable Mongo replica set (binary 7.0.24) and a local fake SMTP server, not production services. P08 Docker E2E remains a separate job.

## 5. Runtime and dependency matrix

| Area | Repository evidence | CI implication |
| --- | --- | --- |
| Node services/shared | Root lockfile v3; `infrastructure/node/Dockerfile` uses `node:26-alpine`; root `package.json` declares no `engines`/packageManager pin. | Use a deliberate Node version compatible with the production image (owner must confirm pin policy); use `npm ci` from root lock. The mutable Docker tag and missing engines declaration are reproducibility gaps, not permission to edit manifests in SCOUT. |
| Web frontend | Separate lockfile v3 and scripts; not in root workspaces. | Separate install/job using `apps/web/package-lock.json`, avoid root workspace assumptions. |
| Chat | `requires-python = ">=3.11"`; `uv.lock` exists but uv version itself is not pinned in repo. | Pin Python 3.11+ and uv tool version in CI; use locked sync. |
| Document | Java 21; Maven Wrapper 3.3.4 downloading Maven 3.9.11. Dockerfile build image independently names Maven 3.9.9. | Use wrapper for CI and Java 21; reconcile image/tool versions only in a separately approved change if needed. |
| Gateway | Lua plugin installed under Lua 5.1 path, Kong base tag `kong:3.10`; OPA image is `latest`; policy imports `rego.v1`. | Pin LuaJIT and OPA versions/immutable digests in CI after compatibility review; do not use mutable `latest` for a required security gate. |
| Sandbox | Compose uses service images and local generated environment; stack includes data stores and MinIO. | Run only on ephemeral hosted runner with unique project name and no production secrets; verify teardown and ensure no external volumes/data are used. |

## 6. P06 runner feasibility and exact snapshot limitation

**Runner feasibility: high; current execution readiness: blocked.** The P06 handler test is plain Lua with standard library, test dependency stubs, and built-in assertions; it does not need Kong to boot or OPA to listen. Run it with `luajit .../handler_spec.lua` using the repository-root working directory. The plugin's module layout and Kong base tag indicate Lua 5.1/LuaJIT compatibility is the target, but the exact LuaJIT version must be selected and then proved by running the suite. The Rego syntax requires an OPA binary that accepts `import rego.v1`; current `OPA_IMAGE=latest` is not a reproducible version contract. Select an exact OPA version (or image digest), print `opa version`, and require `opa test infrastructure/gateway/opa/policies -v` to pass before merge.

GitHub-hosted Ubuntu jobs avoid the Windows Docker Desktop/Codex sandbox boundary. Use either verified pinned tool installers/releases or immutable official container images; do not assume `kong:3.10` exposes the needed interpreter until a CI probe confirms the executable. No image digest or exact OPA release can be certified from this repository snapshot alone.

GitHub Actions cannot check out the current dirty working tree. At SCOUT, all P06 COOK changes remain unstaged/uncommitted and `origin/Linh` equals HEAD before those changes. To run the **exact** P06 snapshot on GitHub-hosted runners, the owner must authorize creating a commit on a dedicated PR branch containing only the approved P06 paths (or equivalent reviewable commit), then open/update a PR. Do not upload local `.env`, test data, or a patch containing unrelated work. No commit/push is authorized by this SCOUT.

## 7. What can run / what is blocked

- **Test coverage exists:** Node unit/platform, frontend Vitest and Playwright, Java JUnit, Python pytest, P06 Lua/OPA regressions, sandbox config and Docker E2E. Prior reports include individual PASS evidence for P01–P05/P07, but these are historical and scoped.
- **No workflow can run now:** no workflow YAML exists, and the P06 source/test are local-only. SCOUT did not execute tests.
- **Straightforward hosted jobs after an approved workflow/commit:** Node build/typecheck/unit/platform; frontend typecheck/build/Vitest; Python pytest; P07 shared tests; P06 Lua/OPA suites. Each needs pinned runtime versions and exact commands.
- **Needs service provisioning or stronger test controls:** P01/P02 MongoMemoryServer binary; P03 Redis; P05 Playwright browser; P08 full Docker Compose stack. P03's Redis test can silently assumption-skip unless `P03_REDIS_PORT` is set and results are inspected.
- **Not evidence of finished functionality:** P08 plan is DRAFT; P09 is NO-OP; gateway does not become E2E/production-ready because its handler unit tests pass.

## 8. Recommended CI architecture

### Recommended first implementation — one workflow, independent jobs

Proposed future owner scope: `.github/workflows/ci.yml` only at first, with stable jobs:

1. `node-services` — root `npm ci`, build/typecheck, root unit/config/contract tests, platform integration, plus explicit Auth/Tenant service-local regression tests.
2. `web` — `npm ci` under `apps/web`; typecheck/build/Vitest; Playwright in a separately visible job or separate workflow if runtime cost warrants.
3. `document-java` — Java 21 + Maven Wrapper; Redis service and `P03_REDIS_PORT`; fail if the real Redis test is skipped.
4. `chat-python` — pinned Python/uv; locked sync and pytest without provider secrets.
5. `gateway-security` — LuaJIT and OPA pinned independently; run exactly the two P06 commands and retain versions/logs.
6. `sandbox-integration` — optional until P08 plan is approved; ephemeral Docker Compose only, with isolated project/ports/temp environment and guaranteed teardown.
7. `ci-required` — stable required check depending on required jobs, with `if: always()` and explicit failure for failed/cancelled/unexpectedly skipped required jobs. Do not allow `continue-on-error` for security jobs. Keep P08/E2E optional until approved, so its absence cannot silently mask P06 failure.

Use `pull_request` as the merge-gating event and optionally `workflow_dispatch` for owner-requested diagnostics. Avoid `pull_request_target`; no deployment or secret-bearing job belongs in this workflow. Do not use path filters on required checks unless the aggregator safely reports every required job on every PR. If a merge queue is enabled, add a separate `merge_group` trigger after owner confirms that setting.

Alternative: split into reusable workflows by stack after the first CI version stabilizes. This improves ownership boundaries but multiplies files, action references and permissions surfaces. A self-hosted runner is not recommended: it would execute PR code on a persistent user machine and repeats the current Windows sandbox/engine access problem.

## 9. Security and governance recommendations

- Set workflow/job `permissions` explicitly to minimum required; build/test jobs should need only `contents: read`. Do not grant `packages: write`, `actions: write`, `id-token: write`, or repository write access.
- Use `pull_request` with no production secrets; never use `pull_request_target` to checkout/execute untrusted PR code. GitHub documents full-length SHA pinning as the immutable action reference and recommends least privilege: [Secure use reference](https://docs.github.com/en/actions/reference/security/secure-use).
- Pin each third-party action to a verified full commit SHA (not a moving major tag); use first-party actions only where needed. Pin runner OS where practical and tool/container versions; use digests for security-sensitive containers.
- Do not pass production secrets, real `.env`, user data, database dumps, or cloud credentials. Existing tests use synthetic credentials or local fakes; P08 should generate isolated temporary credentials at job runtime.
- Do not request privileged containers. Prefer GitHub-hosted Ubuntu for the Compose integration job; use only required service containers and disposable data.
- Cache only dependency downloads keyed by committed lockfiles and trusted scope; never cache `.env`, Mongo database files, Docker volumes, test fixtures containing tokens, or built artifacts shared with untrusted workflows. First P06 run can skip caching because suite is small.
- Set `timeout-minutes` per job (short P06/unit jobs, longer Mongo/Java/Python, explicit ceiling for Playwright/sandbox). Cancel superseded PR runs with concurrency controls. Keep logs free of env dumps.
- Retain only non-sensitive test reports/logs, e.g. 7 days; do not artifact `.env`, generated cookies/JWTs, trace files with credentials, or service volumes.
- Keep required check names stable and configure branch protection/rulesets for the protected integration branch. Require `ci-required`, prohibit bypass unless owner approves emergency policy, and ensure required jobs cannot be skipped/neutral-success. GitHub notes skipped path/commit-filtered workflows can leave required checks pending; required status checks must be triggered by eligible PR events. See [skip workflow runs](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/skip-workflow-runs) and [required status troubleshooting](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks).
- `workflow_dispatch` requires the workflow to exist on the default branch; dispatch checks on a PR branch do not satisfy that PR's required check. Keep `pull_request` as gate, with dispatch only supplementary. See [Manually running a workflow](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow) and [required status troubleshooting](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks).
- Repository Actions policy, branch protection, required check settings, allowed actions, runner-minute quota and billing were not inspectable from this local read-only checkout. These are owner/admin decisions, not verified repository capabilities.

## 10. Future file scope and order

Initial proposed owner scope after approval:

| File | Purpose | Current status |
| --- | --- | --- |
| `.github/workflows/ci.yml` | Central PR CI with independent stack jobs and stable required aggregator. | Does not exist; proposed, not approved. |
| `scripts/ci/**` | Only add if workflow commands need small reproducible helpers; name each file in PLAN before writing. | No helper currently required by the inspected test harnesses. |
| `docs/development/ci.md` | Document runner versions, commands, local parity and required checks after workflow is proven. | Optional; needs owner scope approval. |

Suggested order: (1) approve runtime/version policy and workflow ownership; (2) create CI plan with P06 as first quick security job and Node/Web/Java/Python independent jobs; (3) commit P06 approved diff onto a dedicated PR ref so runner sees the exact snapshot; (4) implement workflow and validate required/no-skip behavior on PR; (5) add P08 Compose job only after its DRAFT plan is approved and environment isolation/cleanup gates are settled; (6) owner separately enables branch protection checks.

## 11. Decisions and dependencies for owner

1. Approve the initial file owner/scope `.github/workflows/ci.yml`, and whether any helper/docs file may be included later.
2. Approve supported/pinned runtime policy: Node version (Dockerfile currently says Node 26 but manifests have no engines), Python 3.11 + uv version, Java 21/Maven Wrapper, LuaJIT 2.1-compatible build, and exact OPA release supporting `rego.v1`.
3. Authorize a dedicated P06 commit/PR branch so GitHub-hosted Actions can see the currently uncommitted snapshot. CI cannot test working-tree-only files.
4. Confirm protected target branch (`main`, `Linh`, or both), required status checks, merge queue usage, allowed actions policy, fork PR policy, and Actions budget. Current refs show `Linh` and `main` differ by 23 local commits.
5. Decide whether P08 full Docker Compose E2E is a required merge gate after P08 plan approval, or a separate manually requested integration gate.
6. Decide retention policy and whether all job artifacts are needed; default recommendation is short-lived test logs only.

## 12. Evidence and commands run

Read-only Git commands included `git status --short --branch`, `git branch -vv`, `git worktree list`, `git rev-list --left-right --count`, `git log`, commit ancestry checks, `git diff --name-status`, `git diff --cached --name-status`, `git diff --check`, and successful live `git ls-remote` for `origin/Linh` and `origin/main`. `git diff --check` exit 0. No `npm`, pytest, Maven, Lua, OPA, Docker Compose, or GitHub workflow command was run as a test in SCOUT.

## 13. Recommended next step

Stop at SCOUT. Ask the owner to approve CI scope, runtime pins and a safe P06 PR snapshot; then run a separate PLAN stage. No workflow creation, remote mutation, P06 TEST, or stage transition is authorized by this report.
