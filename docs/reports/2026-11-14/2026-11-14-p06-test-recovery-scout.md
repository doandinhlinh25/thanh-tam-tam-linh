# P06 Test Recovery — SCOUT

- Task: `P06-TEST-RECOVERY`
- Date: 2026-11-14
- Mode: `READ_ONLY_INVESTIGATION`
- Result: `P06_SCOUT_COMPLETE_TEST_RECOVERY_PLAN_REQUIRED`
- Scope: investigate P06 snapshot, test blockers, Kong/OPA security state, CI-00 dependency and recovery gates. No runtime tests or Git writes were performed.

## 1. Executive summary

P06 has a coherent, locally committed test snapshot, but it is **not integrated into the live `Linh` branch**. Local `Linh` and live `origin/Linh` are both at P05 commit `3d9ace60300733a500e0c35016b1377706e2fcff`. The isolated local branch `ai/ci-p06-test-snapshot-r1` contains the CI workflow commit `fddc9a36ba3a49f925245a3c9bd90c6f3b1508eb` and P06 commit `271e0e716c820e69d263f0827de15670049f534a`; its worktree is clean. The four approved P06 files in the dirty `Linh` worktree have the same Git blob IDs and SHA-256 content hashes as the P06 snapshot.

The underlying reason TEST is incomplete is twofold:

1. **No executable local test environment:** LuaJIT and OPA are not found; Docker CLI exists, but its engine named pipe is absent/unavailable and Docker profile access is denied. WSL status returns `E_ACCESSDENIED`; cached image availability cannot be determined. No regression tests were run in this SCOUT.
2. **No remote test snapshot:** the live `Linh` ref contains only the P05 commit. The P06 and CI commits remain local; the workflow file is absent from the root `Linh` working tree’s Git index and from the live branch. There is no GitHub Actions run evidence for this snapshot.

Static inspection of the P06 snapshot shows the approved fail-closed change: `opa_failure` always exits with the configured unavailable status; the `fail_open` schema key remains but no longer bypasses the response. The current checked-in policy still denies by default and has no allow rule. These are **static findings only**, not TEST PASS. The remote `Linh` source is still the pre-P06 handler: it retains the old `if config.fail_open then return end` branch. The checked-in route configuration does not set `fail_open`, so the bypass requires an override; no active deployed configuration was inspected.

No P06 REVIEW report was found under `docs/reports/**` by searching filenames matching `p06.*review` or `gateway.*review`; record `EVIDENCE_NOT_FOUND`. Existing P06 SCOUT, approved plan, TEST R1/R2 and environment recovery reports were found. CI-00 SCOUT/plan/COOK/TEST preflight artifacts and handoff were also found.

Recommended route: use the approved isolated snapshot with GitHub-hosted Phase 1 CI as the primary recovery path, after separate owner authorization for remote transfer/PR and confirmation of Actions settings. Local recovery is a fallback requiring an approved, available LuaJIT/OPA runner or environment change. Do not integrate P06 until actual Lua and OPA regression tests pass and an independent REVIEW is approved.

## 2. Git and remote baseline

Read-only commands included `git branch --show-current`, `git rev-parse HEAD`, `git status --short --branch`, `git diff --check`, `git diff --cached --name-status`, `git branch -vv`, `git log -10 --oneline --decorate`, `git worktree list --porcelain`, and `git remote -v`, each using per-command `safe.directory` because the current Windows user differs from repository owner.

| Fact | Verified result |
|---|---|
| Local root branch / HEAD | `Linh` / `3d9ace60300733a500e0c35016b1377706e2fcff` |
| Live remote `origin/Linh` | `3d9ace60300733a500e0c35016b1377706e2fcff`, read using `git ls-remote` (sandbox attempt failed; approved read-only elevated retry succeeded) |
| Remote URL | `https://github.com/doandinhlinh25/thanh-tam-tam-linh.git` |
| Local `main` worktree | `8aaceec1c4d4958e69536c622ad78dc58825ad29` |
| P05 parent | `6619a1d444a39ca8099f2b99e54a6ea37339192a` |
| Working tree | Dirty; staged diff empty; existing modified/untracked files preserved; `git diff --check` exit 0 |
| Worktrees | 20 registered. The P06 snapshot worktree is `.../.worktrees/ci-p06-test-snapshot-r1`, branch `ai/ci-p06-test-snapshot-r1`, HEAD `271e0e716c820e69d263f0827de15670049f534a`, clean. |
| Rebase marker | Existing `.git/REBASE_HEAD` remains preserved (target `6b789ab17bed71516bf72cbd2fa8ee652e5a8e15`, SHA-256 `89BCCCDFE1A4913200F4EFFC899B8A159B14AEB5B5A5FF144B6D3489F85D838D`). No rebase state directory or other operation marker was observed. This is not treated as a reason to alter metadata. |

The live `Linh` ref is at P05, not at either local snapshot commit. The P06 snapshot is a child of P05 through the CI commit, but is not an ancestor of remote `Linh`. No fetch, branch, worktree, index or ref mutation occurred.

### Dirty root worktree classification

- P06 tracked modifications: `infrastructure/gateway/README.md`, `infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua`, `infrastructure/gateway/opa/policies/authz_test.rego`.
- P06 untracked file: `infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua`.
- CI-00 untracked file in root `Linh`: `.github/workflows/ci.yml`.
- Other modified/untracked work includes an assignment, test artifacts, plans, handoffs, reports, prompts, output PDFs and numerous worktree directories. It was not changed by this investigation.
- No P06 file was staged in the root worktree. The snapshot worktree carries the approved CI/P06 commits and is clean.

## 3. Exact P06 snapshot inventory

Approved plan `docs/plans/2026-11-03/p06-gateway.md` approves A01–A05 only; D01–D03 remain deferred. Snapshot ancestry is:

```text
3d9ace60300733a500e0c35016b1377706e2fcff (P05)
└─ fddc9a36ba3a49f925245a3c9bd90c6f3b1508eb (CI workflow only)
   └─ 271e0e716c820e69d263f0827de15670049f534a (P06 four-file commit)
```

| File | P05 HEAD blob | Dirty `Linh` content blob | Snapshot blob | Dirty `Linh` status | Summary / integration |
|---|---|---|---|---|---|
| `infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua` | `3423586ac59b0d3a9404ee12f18890e17a6f2ea4` | `949d55890513cf2963e9f4bd2d8c6c1d9bf2f16d` | same as `Linh` | modified | Removes `fail_open` bypass; not in remote branch |
| `infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua` | absent | `8268cc98ed39e5b531e585e9eb16679c329c6bec` | same as `Linh` | untracked | Standalone handler regression harness; not in remote branch |
| `infrastructure/gateway/opa/policies/authz_test.rego` | `8dc8b668ae08e49e9adcab47a07bac9dbec15228` | `707f346cd7945adbac456abcdd6465ff63098f0b` | same as `Linh` | modified | Adds deny regressions; not in remote branch |
| `infrastructure/gateway/README.md` | `0384ac4926dca45fba45d05e9a49bc6fc81ae424` | `749d05dbda804ae09a85ded0f055e179a9e5af57` | same as `Linh` | modified | Clarifies AS-IS/TO-BE/GAP; not in remote branch |

Git blob SHA is distinct from SHA-256 of file bytes. Snapshot SHA-256 values, also matching the `Linh` working files, are: handler `F94B3FE64FA16769C4806061D8412FF192C0E8715CD64C85D48D54642B40C64B`; Lua test `8F39CA19C0D6DF2D6CD10CF70F7A020ED52BB2194500E529990550E44B722F92`; Rego test `4D95D2CB36AD9F9649FEEF724EC8E2CCF5736F93E7DD614C83EE5967F41FD3FA`; README `B9DB310B99BF3D162722AECC13F3FB37427622A190571BFBA2A9B4E16BE4934`.

The CI commit contains only `.github/workflows/ci.yml`. The P06 commit contains exactly the four approved paths above. No P05 file is in either commit. `schema.lua`, `authz.rego`, `kong.yml`, and `compose.yaml` are unchanged by P06. The exact snapshot is present and internally consistent; it is **not remotely integrated or tested**.

## 4. Kong/OPA security findings

### Fail-closed behavior

- The P05/remote handler contains `if config.fail_open then return end` inside `opa_failure`; a configured `fail_open=true` can let the request continue on encoding failure, request/connection error, non-2xx response, or JSON decode failure. This is a confirmed bypass path in the current remote source **conditional on that setting being enabled**. `kong.yml` omits the setting and schema default is false; no external runtime config was available.
- In P06 snapshot, the bypass branch is removed. Those failure paths return `config.unavailable_status` (default 503) regardless of `fail_open`; schema key/default remain unchanged. Missing `result` and non-allow decisions fall through to denial (default 403). Source inspection supports fail-closed control flow, but tests did not execute.
- The harness supplies both boolean values and asserts failure status. It stubs cjson/HTTP/Kong, so it proves neither real JSON decoding nor network/runtime behavior until executed.

### Default deny and decision contract

- `authz.rego` imports `rego.v1` and defines a default object decision with `allow:false`, status 403 and a denial message. There is no allow rule in the repository policy.
- Rego tests cover default deny, empty input, missing request fields, and forged identity headers. They are not executed in this environment.
- Handler tests model object `allow:false`, object `allow:true`, boolean `true` and boolean `false`. `allow:true` and boolean `true` only prove handler response-shape compatibility via a stub; they do not mean current OPA policy can allow. Bare boolean `result == true` remains per deferred D01; external bundles/consumers are unverified.
- Coverage gaps to consider in a recovery PLAN: unexpected decision types (`string`, number, null), missing/invalid response status/body, real cjson malformed-body parsing, `fail_open` omitted/default path, and end-to-end policy-to-handler behavior. Any scope expansion still needs owner approval.

### Identity headers and routes

- Current protected routes are tenant, billing and notification; each attaches `opa-authorizer`. `/api/identity/auth` is public in the declarative route config and has no OPA plugin; its upstream is a health-only skeleton. No authentication integration is evidenced.
- `forward_headers` defaults to empty and is not set on current protected routes. The handler forwards raw client request values only for explicitly configured header names; it neither authenticates nor strips them. Tests check three spoof headers are absent from OPA input with an empty allowlist, and Rego defaults them to deny. No current spoof-based grant is demonstrated. Classify as `POTENTIAL RISK` / authentication gap, not a confirmed exploit; do not add an auth subsystem in this task.
- Because the checked-in policy has no allow rule, protected routes are currently deny-all. That is fail-safe but leaves authorization functionality unavailable; do not claim successful authorized access or production readiness.

### Runtime configuration

- `compose.yaml` statically binds host Kong Admin to `127.0.0.1:${KONG_ADMIN_PORT}` while Kong listens on `0.0.0.0:8001` inside its container. OPA has no host `ports:` entry and shares the `saas-gateway` Docker network. Runtime reachability was not tested.
- `.env.example` pins Kong with `kong:3.10` but uses `openpolicyagent/opa:latest`; mutable OPA image tag is a reproducibility/supply-chain risk. The approved P06 scope explicitly leaves Compose/topology unchanged; record as residual configuration risk for CI/P08 or an separately approved owner plan.
- No secret `.env` was read; `infrastructure/gateway/.env` was absent at check time. No Compose stack was started or parsed during this SCOUT.

## 5. Test environment and root-cause analysis

| Tool | Current observation | Consequence |
|---|---|---|
| Lua | Not found in PATH | No host Lua runner |
| LuaJIT | Not found in PATH | Lua handler suite cannot run locally |
| OPA CLI | Not found in PATH | Rego suite cannot run locally |
| Kong/OpenResty | Not found in PATH | No local live gateway runner |
| Docker CLI | Found, version 29.3.1 | Client only; not sufficient for tests |
| Docker engine | `docker version`, `docker info --format '{{.ServerVersion}}'`, `docker image ls` exit 1; named pipe `npipe:////./pipe/docker_engine` not found; Docker config access denied | Engine unavailable in this AI process; cache inventory unknown, not empty |
| Docker Compose | v5.1.1 command available | No runtime Compose action allowed/performed; Compose needs an engine for stack execution |
| WSL/Bash | WSL status returns `E_ACCESSDENIED`; `bash.exe` is Windows WSL launcher | Cannot use Bash as a local CI substitute |
| actionlint | Not found | Workflow lint not run locally |
| GitHub Actions | No P06 run found in the available P06/CI artifacts; workflow absent from live `Linh` | No evidence of remote test execution; Actions settings/quota remain unverified |

Historical P06 TEST R1/R2 and environment-recovery reports independently record no LuaJIT/OPA and unavailable Docker engine. This SCOUT rechecked the current tool paths and Docker/WSL read-only status; those blockers persist in this AI session. The precise cause of Docker/WSL access limitations outside this session remains unverified. No tools were installed and no regression tests were run.

Separate from the local runner block, there is a delivery block: both P06 and CI commits remain only in the local snapshot branch. Live `origin/Linh` is at P05, so it does not contain the P06 test file or CI workflow. This prevents obtaining a GitHub Actions run for the exact snapshot until owner-approved remote transfer/PR steps are performed.

## 6. Security regression matrix

“Covered” means present in test code, not executed. Every row below is `NOT EXECUTED` in this SCOUT.

| ID | Test case / expected | Existing coverage | Runtime / evidence status |
|---|---|---|---|
| P06-L01 | Handler receives object `{allow:true}` and continues | Covered by handler stub; current policy has no allow | LuaJIT required; NOT EXECUTED |
| P06-L02 | Object `{allow:false}` denies | Covered by handler stub | LuaJIT required; NOT EXECUTED |
| P06-L03 | OPA timeout returns unavailable status, no fall-through, for both `fail_open` values | Covered by stub case | LuaJIT required; NOT EXECUTED |
| P06-L04 | Connection refused fails closed for both values | Covered by stub case | LuaJIT required; NOT EXECUTED |
| P06-L05 | OPA HTTP 400 and 500 fail closed; handler rejects all non-2xx | 400/500 covered; other codes not individually enumerated | LuaJIT required; NOT EXECUTED |
| P06-L06 | Malformed JSON fails closed | Error branch modeled by injected `decode_error`; real cjson parsing not exercised by harness | LuaJIT + real cjson integration needed for parser behavior; NOT EXECUTED |
| P06-L07 | Missing `result` denies with 403 | Covered by empty decoded object | LuaJIT required; NOT EXECUTED |
| P06-L08 | `fail_open=false` does not bypass dependency failure | Covered across harness failure cases | LuaJIT required; NOT EXECUTED |
| P06-L09 | `fail_open=true` does not bypass dependency failure | Covered across harness failure cases; strongest P0 acceptance | LuaJIT required; NOT EXECUTED |
| P06-L10 | Request serialization failure fails closed for both values | Covered by injected encode failure | LuaJIT required; NOT EXECUTED |
| P06-O01 | Policy default-denies | Existing and added Rego test | OPA CLI required; NOT EXECUTED |
| P06-O02 | Forged identity input still denies | Added Rego test; there is no explicit allow rule to contrast | OPA CLI required; NOT EXECUTED |
| P06-O03 | `rego.v1` policy syntax executes under pinned OPA | CI plans OPA v1.22.0 and runs `opa test ... -v`; runtime compatibility untested | OPA CLI required; NOT EXECUTED |
| P06-K01 | Tenant/billing/notification routes attach plugin | Static `kong.yml` inspection only | Kong/Compose config/runtime needed for execution; not tested |
| P06-K02 | Public identity route remains unblocked by plugin | Static route inspection only; upstream is skeleton | Kong runtime needed; not tested |
| P06-K03 | OPA unavailable never grants protected request | Static handler path plus stub coverage; no live proxy/OPA outage probe | LuaJIT suite plus Kong/OPA runtime needed; NOT EXECUTED |
| P06-K04 | Client identity headers do not become trusted evidence | Empty configured forward list; handler test asserts absent payload fields; policy test denies forged headers | LuaJIT/OPA tests not run; no authentication E2E evidence |

## 7. CI-00 dependency assessment

The local snapshot workflow `.github/workflows/ci.yml` has `pull_request` only, `contents: read`, GitHub-hosted `ubuntu-24.04`, timeouts, and jobs `gateway-lua`, `gateway-opa`, `ci-p06-security`. It pins `actions/checkout` to `3d3c42e5aac5ba805825da76410c181273ba90b1`, LuaJIT Ubuntu package version plus SHA-256, and OPA v1.22.0 Linux static asset plus SHA-256. It runs the actual test paths and an aggregator that only succeeds when both dependencies report exactly `success`.

Plan/report records static YAML/structure checks as passing at COOK; `actionlint` was unavailable, Bash syntax validation was blocked by WSL `E_ACCESSDENIED`; Lua/OPA tests and any GitHub run were not executed. Runtime install availability, checksum download, Rego compatibility and aggregator scheduler behavior are therefore still unverified on a real runner. No P06 `TEST_PASS` may be inferred from CI workflow presence.

The live `Linh` ref currently lacks `.github/workflows/ci.yml` (earlier read-only GitHub content lookup returned 404) and lacks the P06 Lua test file. A same-repository PR containing the workflow and P06 commits is the planned way to exercise `pull_request`; actual triggering is contingent on GitHub Actions being enabled/allowed, no merge conflict, runner availability and repository policy. Owner must verify these settings and the observed run. Capture PR head SHA and workflow merge SHA because pull-request CI commonly checks the merged result. No Actions settings were inspected or changed in this SCOUT.

CI-00 owns workflow changes, pins, runner, aggregator and GitHub settings. P06 owns the four Gateway files and their behavior. P06 should not alter `.github/workflows/ci.yml` under this task.

## 8. Recovery options

| Criterion | Local environment | GitHub-hosted Actions |
|---|---|---|
| Feasibility now | Blocked: no LuaJIT/OPA; Docker pipe unavailable; WSL access denied | Technically prepared in local snapshot, but not on remote; no run yet |
| Minimum next action | Owner/admin supplies approved LuaJIT/OPA runner or separately authorizes a system/environment action | Owner separately authorizes snapshot push/PR and verifies Actions policy/runner/quota |
| Runtime reproducibility | Lower unless exact versions/checksums and setup are documented | Higher: workflow pins Ubuntu runner family, LuaJIT package/hash, OPA version/hash and checkout SHA |
| Test evidence | Commands/output can be captured locally; does not itself prove GitHub merge gate | Job logs, exit codes, PR head/merge SHA and aggregator result are recorded by the run |
| Git risk | None if run against a read-only snapshot, but environment recovery can affect host | Requires controlled publication of exactly two local commits and a PR; must avoid unrelated dirty `Linh` work |
| Governance risk | Requires environment approval; no production credentials needed | Actions enablement, allowed-actions policy, quota, PR approvals and required checks unknown |
| Recommendation | Fallback if a pre-authorized isolated runner becomes available | Preferred recovery route after owner approves exact remote snapshot/PR actions |

No runner, image, branch, worktree, commit, PR or workflow run was created by this SCOUT.

## 9. Blocker register

| ID / category | Severity / state | Evidence and cause | Owner / remediation / closure criteria |
|---|---|---|---|
| P06-B01 `TEST_ENVIRONMENT` | P0 blocker, confirmed | LuaJIT/OPA absent; Docker named pipe unavailable; image cache unreadable; WSL `E_ACCESSDENIED` | Environment owner: provide approved compatible runner. Close when actual LuaJIT harness and `opa test` run on exact snapshot with versions, exit codes and all required tests PASS. |
| P06-B02 `GIT_SNAPSHOT` | P0 integration blocker, confirmed | Live remote `Linh` = P05; P06 four-file commit `271e0e7` only exists in local snapshot branch; local `Linh` files are dirty/untracked | Project owner/P06+CI owners: authorize exact isolated snapshot publication/PR. Close when PR diff is the intended P06 four files plus CI workflow, correct base and head SHA verified. |
| P06-B03 `CI_GOVERNANCE` | High, owner verification required | Actions policy, hosted runner/quota, branch rules, required checks and PR workflow permissions unknown | Repository owner: verify settings and allow PR test run. Close with current settings evidence and one run on approved snapshot. |
| P06-B04 `TEST_COVERAGE` | Medium, confirmed gaps | Handler stubs model decode failure but do not invoke real cjson; invalid decision-type/status cases and live route/outage probes absent | P06/CI owners: decide in a PLAN whether existing scope requires added tests; no test edits in this SCOUT. Close by running approved tests and recording any approved coverage gaps. |
| P06-B05 `APPROVAL_REQUIRED` | High, confirmed | No authorization in this task for push, PR, CI trigger, local install, Docker/WSL changes | Project owner: grant specific next-stage/environment/remote actions. Close with explicit scope-specific approval. |
| P06-B06 `CODE_DEFECT` (remote baseline) | Conditional fail-open path, statically confirmed | Remote handler source at P05 baseline has `if config.fail_open then return end`; checked-in routes omit flag so default is false; external runtime configs unknown | P06 owner: ensure approved A01 snapshot tested and integrated. Do not alter routes or design auth. Close when fail-open tests PASS and approved change is reviewed/integrated. |
| P06-B07 `CI_GOVERNANCE` (residual reproducibility) | Medium potential risk | `OPA_IMAGE=...:latest` in `.env.example`; workflow uses fixed OPA binary version/hash, but Compose remains mutable | CI/P08 owner: decide separately whether to pin Compose image under its own approval. Not a blocker for the approved static P06 scope, but avoid claiming Compose runtime reproducibility. |

## 10. Approval and stage gates

| Stage | Required before transition |
|---|---|
| Start P06 TEST recovery | Confirm exact P06 snapshot/commit `271e0e7` and its CI parent; confirm no source drift; approve either existing local compatible runner or CI transfer/PR; verify GitHub Actions policy and runner availability. |
| Conclude P06 TEST | Execute LuaJIT `handler_spec.lua` and OPA `opa test infrastructure/gateway/opa/policies -v` on exact snapshot; record tool versions, commands, exit codes, logs and snapshot/head/merge SHA. Both `fail_open=false` and `true` failure cases must fail closed. No skip/unavailable result counts as PASS. |
| Start independent REVIEW | Required Lua and OPA regressions PASS; no unexplained skipped/missing security job; reviewer inspects exact diff and run evidence; D01–D03 remain excluded unless separately approved. |
| Integrate into `Linh` | Independent REVIEW approved; P05 base and remote HEAD revalidated; exact files/commits scoped; post-integration tests rerun; owner separately approves merge. Required status-check policy must be verified rather than assumed. |

## 11. Recommended next step

Create a short recovery PLAN that selects GitHub-hosted Actions as primary, identifies the exact already-prepared local commits, requires owner approval for publication/PR, verifies live Actions settings, and defines test evidence collection. If local runner recovery is preferred, request separate environment approval; do not install tools, start Docker/WSL services or pull images without it.

The main root worktree is not a safe staging source because it contains unrelated dirty/untracked work. Use the already-created clean local snapshot worktree only after rechecking its two commits, file lists and blob IDs; no new worktree is needed. P05 work is already committed and remote; never include assignment, prompt, report, Playwright or other worktree artifacts in P06 publication.

## 12. Evidence and limitations

- Read `AGENTS.md`, `docs/workflow/README.md`, approved P06 plan, P06 handoff, P06 TEST R1/R2 and environment reports, CI-00 plan/COOK report/TEST preflight/handoff, plus source/config/test files in the local snapshot.
- Review-artifact search: `docs/reports/**` for P06/Gateway review filenames returned no result (`EVIDENCE_NOT_FOUND`); this does not prove that no review occurred outside the repository.
- Verified remote by `git ls-remote origin refs/heads/Linh`: `3d9ace60300733a500e0c35016b1377706e2fcff`.
- `git diff --check` exit 0. Snapshot branch status clean. Root working tree remained dirty as it was before this SCOUT.
- Tool availability discovery, `docker version`, `docker info --format '{{.ServerVersion}}'`, `docker image ls`, `docker context show`, and `wsl --status` were read-only. Docker info/image commands exited 1; WSL status returned `E_ACCESSDENIED`.
- No LuaJIT/OPA/Compose regression tests, Docker stack, GitHub Actions workflow, REVIEW, or merge were executed.
- No product code, tests, Gateway config, workflow, remote ref, Git metadata, or other task file was changed. Only this SCOUT report and the P06-owned handoff are updated.

