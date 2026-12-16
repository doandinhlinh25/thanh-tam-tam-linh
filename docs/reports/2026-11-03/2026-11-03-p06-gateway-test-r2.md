# P06 Gateway — TEST R2 — 2026-11-03

**Task:** `2026-11-03-p06-gateway`  
**Stage:** `TEST`  
**Plan:** `docs/plans/2026-11-03/p06-gateway.md` (`APPROVED`, limited scope A01–A05)  
**Final gate:** `BLOCKED_FOR_MERGE`

## A. Git state

- Branch: `Linh`.
- HEAD: `6619a1d444a39ca8099f2b99e54a6ea37339192a` (matches reference).
- Pre-test working tree already contained P06 COOK changes and unrelated work. Tracked modified paths before R2 included `apps/web/src/app/App.test.tsx`, `apps/web/src/features/student/pages/StudentDocumentsPage.tsx`, `docs/documents/assignments/02-platform-saas-Duy-Tam.md`, `infrastructure/gateway/README.md`, `infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua`, and `infrastructure/gateway/opa/policies/authz_test.rego`. The Lua test directory was untracked. There were other pre-existing untracked paths, including P05/P06/P09 artifacts.
- Cached Gateway diff was empty. Unstaged Gateway diff was limited to the three tracked P06 files above; `handler_spec.lua` was an untracked P06 file. `schema.lua`, `authz.rego`, `kong.yml`, and `compose.yaml` had no diff.
- `git diff --check` before test: exit 0.
- No source, test, configuration, plan, or unrelated file was changed during R2. R2 created this report and appended a TEST R2 entry to the P06 handoff. Post-test Git checks are recorded below.

## B. Environment recovery

Host: Microsoft Windows 10.0.26200, x64.

| Tool | Discovery / version | Result |
| --- | --- | --- |
| Lua | `Get-Command lua` / bounded executable-path checks / repository-bounded `rg --files` | `NOT FOUND`; no Lua runner available. |
| LuaJIT | `Get-Command luajit` / bounded executable-path checks / repository-bounded `rg --files` | `NOT FOUND`; no LuaJIT runner available. |
| OPA | `Get-Command opa` / bounded executable-path checks / repository-bounded `rg --files` | `NOT FOUND`; no OPA CLI available. |
| Kong/OpenResty | `Get-Command kong,resty,openresty,nginx` and bounded path checks | `NOT FOUND`; no local runtime found. |
| Docker CLI | `C:\Program Files\Docker\Docker\resources\bin\docker.exe`, version 29.3.1, Windows/amd64 | CLI works; engine access does not. |
| Docker engine | `docker version`; `docker info`; `Get-Service com.docker.service`; process check | Engine requests fail with permission denied connecting to `npipe:////./pipe/docker_engine`; `com.docker.service` reports `Stopped`. Docker Desktop/backend/dockerd processes were not found. Docker context is `default`; listing context metadata also reports access denied under `C:\Users\User\.docker`. |
| Docker cached images | `docker image ls` was not usable because engine is unavailable | Cache inventory is **unknown**, not empty. No image was pulled. |

The Docker CLI also warns that `C:\Users\User\.docker\config.json` is inaccessible. This is an environment access limitation; no Docker config or context was changed. The R2 findings do not establish whether the engine would work with an authorized user session.

## C. Test execution

No Lua or OPA suite ran in R2. Source inspection is not reported as runtime PASS. The Lua test harness imports and executes the production handler via `dofile`, stubs `cjson.safe`, `resty.http`, and Kong globals, and includes both `fail_open` values for dependency and decision cases. Its assertions cover configured 503 responses, deny responses, continuation for allow decisions, timeout application, and client identity headers excluded when `forward_headers` is empty. These are harness review observations only; the harness remains unexecuted and could have runtime/API incompatibilities.

| Test ID | Environment / command | Expected | Actual / evidence | Status |
| --- | --- | --- | --- | --- |
| ER-01 / L01 / L02 / L03 / L04 | Host discovery commands; no suitable interpreter found | Find compatible runner or establish it is unavailable | Windows x64; Lua, LuaJIT, OPA, Kong/OpenResty not found in PATH, bounded known install locations, or repository tool files. | `BLOCKED` |
| L01 / L02 — fail-open matrix | Intended: invoke `infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua` using compatible Lua | Both `fail_open=false` and `true` fail closed for timeout, refusal, HTTP 400/500, malformed JSON; deny missing/false decisions; preserve current allow decision handling | Not executed: no Lua/LuaJIT and Docker engine unavailable. Handler inspection shows dependency errors call `opa_failure` irrespective of `fail_open`; runtime status/termination not proven. | `BLOCKED` |
| L03 — decision compatibility | Same Lua harness | Keep object and boolean decision behavior; missing/false deny | Not executed. Static handler inspection shows `result == true` and object `allow == true` continue; missing/false deny. This confirms current source shape, not runtime compatibility. | `BLOCKED` |
| L04 — identity headers | Same Lua harness | Client-supplied identity headers do not become trusted identity evidence | Not executed. Static handler takes only configured `forward_headers`; route config does not configure identity forwarding. No runtime/end-to-end authentication claim. | `BLOCKED` |
| TEST-G03 — OPA policy regression | Intended: `opa test infrastructure/gateway/opa/policies -v` | Existing default-deny and added deny tests pass; no new allow rule | Not executed: OPA CLI unavailable; Docker engine unavailable. `authz.rego` statically contains only default deny; Rego tests are present but unexecuted. | `BLOCKED` |
| TEST-G05 / C02 — route and network invariants | Static source inspection (`kong.yml`, `compose.yaml`) and Git diff names | Preserve routes, upstreams, network, Admin loopback; no host-published OPA port | Static source shows Admin published as `127.0.0.1:${KONG_ADMIN_PORT}:8001`, OPA has no `ports`, and the gateway network is unchanged. `kong.yml` and `compose.yaml` have no Git diff. Runtime reachability was not checked. | `PASS` — static only |
| C01 — Compose without env | `docker compose -f infrastructure/gateway/compose.yaml config --quiet` | Compose parses when required values supplied | Exit 1; warnings that `KONG_PROXY_PORT`, `KONG_ADMIN_PORT`, `KONG_IMAGE`, `OPA_IMAGE` are unset; service `opa` has neither image nor build context. This is an expected missing-input limitation, not a security regression result. | `NOT RUN` — invalid input context |
| C01 — Compose with example env | `docker compose --env-file infrastructure/gateway/.env.example -f infrastructure/gateway/compose.yaml config --quiet` | Static Compose config parses | Exit 0. Docker CLI warned twice that user Docker config was inaccessible. This validates Compose syntax/interpolation only, not startup or runtime security. | `PASS` — static config only |
| ER-03 / ER-04 — engine and cached images | `docker context show`; `docker context ls`; `docker version`; `docker info --format '{{.ServerVersion}}'`; `docker image ls` | Verify engine and inspect cached images if engine is available | Context `default`; engine command fails on denied `npipe:////./pipe/docker_engine`; service stopped. Image listing could not be completed. | `BLOCKED` |

Required direct Lua and OPA test commands and outcomes:

- `lua infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua` — not run (`lua` unavailable).
- `luajit infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua` — not run (`luajit` unavailable).
- `opa test infrastructure/gateway/opa/policies -v` — not run (`opa` unavailable).

No test result from TEST R1 is reused as an R2 result.

## D. Code and scope verification

| Path | Expected under approved scope | R2 observed state | Status |
| --- | --- | --- | --- |
| `infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua` | A01 removes dependency-failure bypass while retaining decision shapes | Pre-existing P06 diff. Inspected error paths return `unavailable_status`; boolean `result == true` remains. No R2 edit. | `UNVERIFIED` at runtime |
| `infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua` | A02 regression harness, P06-owned untracked file | Present; covers both `fail_open` values and dependency/decision cases in source. Not executable in this environment. | `BLOCKED` |
| `infrastructure/gateway/opa/policies/authz_test.rego` | A03 deny regression tests only | Pre-existing P06 diff; four deny tests visible. Not run. | `BLOCKED` |
| `infrastructure/gateway/README.md` | A04 AS-IS / TO-BE / GAP and limitations | Pre-existing P06 diff. No R2 edit. | `PASS` — static scope only |
| `infrastructure/gateway/kong/kong.yml` | A05 read-only; routes/upstreams unchanged | No diff. Existing routes include identity, tenant, billing, notification. Identity points to `identity-service`; source does not prove backend readiness. | `PASS` — static scope only |
| `infrastructure/gateway/compose.yaml` | A05 read-only; ports/network unchanged | No diff. Admin host binding is loopback; OPA is not host-published. Compose config with `.env.example` parses; runtime unverified. | `PASS` — static scope only |
| `infrastructure/gateway/kong/plugins/opa-authorizer/schema.lua` | Must remain unchanged | No diff; `fail_open` key remains in existing schema. | `PASS` — static scope only |
| `infrastructure/gateway/opa/policies/authz.rego` | Must remain unchanged; no allow rule added | No diff; policy remains default deny only. | `PASS` — static scope only |
| D01–D03 | Must remain deferred | Boolean decision remains. No auth integration, routes/upstream/port/network changes in P06 diff. No evidence D01–D03 were implemented. | `PASS` — static scope only |

The existing working tree also contains unrelated modified paths. This test did not attribute those paths to P06 or alter them.

## E. Security findings

- **CRITICAL — none reproduced.** Runtime security tests did not execute, so this is not evidence that all runtime bypasses are absent.
- **HIGH — unresolved verification gap:** the approved P0 fail-closed behavior has only been inspected statically in R2. Both `fail_open` settings still require executable regression results before merge.
- **MEDIUM — unresolved verification gap:** OPA deny regression suite and the Lua decision-shape suite were not run.
- **LOW / UNVERIFIED — identity headers:** current route config does not forward identity headers and plugin input selects only configured header names; no authentication integration is present. Spoof resistance is only statically inspected and not runtime/E2E verified. Treat client identity headers as untrusted; do not claim authentication complete.
- **INFORMATIONAL — Docker environment:** Docker CLI 29.3.1 is installed, but the configured engine pipe is inaccessible and the service is stopped. Image cache cannot be inspected. The inaccessible Docker user config produces warnings.
- **INFORMATIONAL — OPA contract:** the repository policy emits an object default-deny decision. Handler still accepts bare boolean `true` as previously specified; external bundle compatibility is not established, and D01 remains deferred.

## F. Merge gate

`TEST_STATUS = BLOCKED_FOR_MERGE`

The mandatory Lua handler regressions for both `fail_open` settings and the OPA policy tests could not run because no host runner was found and Docker engine access is unavailable. Static inspection and Compose config parsing do not meet the approved security merge gate. No FAIL was observed because no security test executed; runtime behavior remains unverified.

## G. Owner actions

1. Provide an authorized test environment with compatible Lua/LuaJIT and OPA executables, or make an approved Docker engine available with already-cached, trusted images. No installation, pull, service start, or context/config change was performed here.
2. Run the three exact commands listed in section C and retain interpreter versions, exit codes, and test counts/output.
3. If any security test fails or reveals a bypass, stop and return to the owner for a separate approved COOK scope; do not weaken assertions in TEST.
4. Once required suites PASS and evidence is attached, request the separate REVIEW stage. TEST R2 does not authorize merge.

## H. Post-test evidence and handoff

Read-only checks run after report preparation:

- `git -c safe.directory='C:/Users/User/MyProjects/thanh-tam-tam-linh' status --short --branch`
- `git -c safe.directory='C:/Users/User/MyProjects/thanh-tam-tam-linh' rev-parse HEAD`
- `git -c safe.directory='C:/Users/User/MyProjects/thanh-tam-tam-linh' diff --name-status`
- `git -c safe.directory='C:/Users/User/MyProjects/thanh-tam-tam-linh' diff --cached --name-status`
- `git -c safe.directory='C:/Users/User/MyProjects/thanh-tam-tam-linh' diff --check`

Expected post-test delta: only this new report and the appended P06 TEST R2 handoff entry; no source/test/config modification. Preserve all pre-existing working tree changes.

Next step: owner restores/provides an approved test runner; rerun required suites and retain evidence. Stop at TEST R2; no transition to REVIEW was made.
