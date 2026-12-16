# Plan: P06 Gateway Kong/OPA Security Hardening R0 — PLAN R2

- Task ID: `2026-11-03-p06-gateway`
- Status: `APPROVED (by project owner, 2026-11-03)`
- Review state: PLAN R1 was `REQUEST CHANGES — NOT APPROVED`; PLAN R2 was approved by the project owner for limited scope A01–A05. D01–D03 remain deferred and excluded.
- Inputs: P06 v1.0 prompt; P06 SCOUT report and handoff; PLAN R1 and review; root `AGENTS.md`; `docs/workflow/README.md`; V4 reference; current Gateway source.
- Baseline: branch `Linh`, HEAD `6619a1d444a39ca8099f2b99e54a6ea37339192a`, as requested. Working tree is already dirty outside Gateway; staged and unstaged `infrastructure/gateway/**` diffs are empty.

## 1. Objective and background

Implement the approved limited scope for R0 Gateway hardening. Only A01–A05 are approved. D01–D03 remain deferred. No route, network, schema key, policy decision, authentication mechanism, or public API expansion is authorized.

Current source verification:

- `schema.lua` accepts `fail_open` as a boolean defaulting to false. `handler.lua` returns without `kong.response.exit` from `opa_failure` when it is true. For false, the failure response uses `unavailable_status` (default 503).
- Encoding failure, missing response/transport error, every non-2xx OPA response and JSON decode failure call `opa_failure`. A valid 2xx JSON document without `result` falls through to the deny response (default 403).
- The handler currently accepts `response_body.result == true` or an object where `result.allow == true`; bare false and other shapes deny.
- The checked-in `kong.yml` uses the same OPA decision URL for tenant, billing and notification. The repository policy directory contains the object-valued default-deny policy and its tests; no local policy provides an allow rule or boolean decision. External deployed bundles are not available in this checkout.
- `forward_headers` defaults to an empty list and is not configured on current protected routes. The handler copies raw request values only for configured names; it does not mint trusted identity or strip incoming headers. The current policy denies regardless. No current spoof-based grant is demonstrated.
- `compose.yaml` maps Kong Admin to `127.0.0.1` on the host and publishes no OPA port. No runtime reachability check has been made.

## 2. Scope and non-goals

**In scope:** A01 fail-closed behavior for existing OPA dependency failures; A02 handler regression tests; A03 Rego regression tests without policy changes; A04 README accuracy; A05 read-only regression checks for current routes, ports and network.

**Non-goals:** new authentication/JWT/introspection integration; changing OPA decision shape; new allow rule; public route or upstream changes; Kong Admin/OPA network changes; service, contract, sandbox, root manifest, global test infrastructure, production or data changes.

## 3. Current-state findings and evidence

| Finding | Evidence in current source | Classification |
| --- | --- | --- |
| F01 `fail_open` branch | `schema.lua` declares boolean `fail_open`; `handler.lua` returns early from `opa_failure` when true. | Confirmed bypass path if enabled during OPA failure; no evidence checked-in routes enable it. |
| F02 identity headers | `forward_headers` defaults to `[]`, absent from `kong.yml`; the handler forwards listed raw request values. Policy always denies. Identity route is public and its checked-in target service only has health routes. | **Potential risk**, not confirmed exploitable vulnerability in current configuration. |
| F03 policy coverage | `authz.rego` has default object deny; `authz_test.rego` covers default deny only. | Test coverage gap; no allow policy exists. |
| F04 response contract | Handler allows bare boolean true and object `allow:true`; repository policy returns an object. No external policy bundle is available to inspect. | Compatibility uncertainty. Do not change boolean behavior in this plan. |
| F05 admin/network | Compose binds Admin host port to loopback; no OPA host port; Kong container listener uses `0.0.0.0`. | Source configuration is loopback-bound on host; runtime reachability unverified. |
| F06 documentation | README describes a “Kong authentication” flow, while the current gateway config has no authentication plugin. Identity route targets a skeleton service. | Documentation mismatch; no route change is authorized. |

## 4. Design and decision scope

### SECTION A — APPROVAL CANDIDATE

These items were approved by the project owner on 2026-11-03 and are the full COOK scope for this turn.

| ID | Finding | Owner file(s) | Proposed result |
| --- | --- | --- | --- |
| P06-A01 | F01 | `infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua` | Keep schema key `fail_open`; remove its bypass effect so OPA dependency failures fail closed for both values. |
| P06-A02 | F01–F04 | `infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua` (new) | Add self-contained handler regression tests; preserve current boolean and object decision behavior. |
| P06-A03 | F03 | `infrastructure/gateway/opa/policies/authz_test.rego` | Add deny tests for empty/incomplete/untrusted input; do not change `authz.rego`. |
| P06-A04 | F06 | `infrastructure/gateway/README.md` | Label AS-IS/TO-BE/GAP and document authentication/backend readiness limitations. |
| P06-A05 | F05, route regression | `kong.yml`, `compose.yaml` (read-only verification) | Verify existing routes, ports and network remain unchanged; no edits planned. |

### SECTION B — DEFERRED / NOT APPROVED

| ID | Finding | Deferred scope | Reopen only when |
| --- | --- | --- | --- |
| P06-D01 | F04 | Do not remove or change handler's `result == true` branch. Preserve both boolean and object decision behavior in A02 tests. | Actual deployed bundle/consumers are inventoried; compatibility is assessed; project owner decides; independent security review is arranged. |
| P06-D02 | F02 | No JWT verifier, introspection, auth middleware, trusted identity context, or header-based auth. | Auth/Identity owner supplies an approved authentication design and scope. If a current bypass is found, stop and report. |
| P06-D03 | F05/F06 | No route, upstream, port, network, topology or Kong Admin changes. | A serious defect is evidenced and project owner approves a separate scoped plan. |

The handler's current boolean acceptance is retained because only the repository policy can be verified and external bundle compatibility is unknown. A02 tests that behavior as a compatibility regression; they do not claim the policy grants access.

## 5. Files and components affected

| File | Action in COOK if approved | Owner / status |
| --- | --- | --- |
| `infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua` | A01 only: remove `fail_open` bypass branch. Do not modify decision-shape logic. | P06 exclusive owner; proposed edit. |
| `infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua` | A02: new standalone Lua test file using module stubs and built-in assertions. | P06 exclusive owner; proposed new file. |
| `infrastructure/gateway/opa/policies/authz_test.rego` | A03: add deny regression cases only. | P06 exclusive owner; proposed edit. |
| `infrastructure/gateway/README.md` | A04: clarify implementation status and route/backend mismatch. | P06 exclusive owner; proposed edit. |
| `infrastructure/gateway/opa/policies/authz.rego` | No edit unless a concrete existing policy bug is found; current plan assumes none. | Read-only by default. |
| `infrastructure/gateway/kong/kong.yml` | No edit; preserve route names/paths/upstreams/plugin attachments. | Read-only A05 check. |
| `infrastructure/gateway/compose.yaml` | No edit; preserve port mappings and network. | Read-only A05 check. |

No file outside `infrastructure/gateway/**` is in the implementation scope. No root manifests, lockfiles or shared tests change.

## 6. Ordered implementation tasks and change cards

### P06-A01 — Remove fail-open bypass, retain schema compatibility

- **Priority / status:** P0-SEC / `APPROVED`.
- **AS-IS / evidence:** `schema.lua` accepts `fail_open=false|true`; `handler.lua::opa_failure` returns with no response for true. This can allow the proxy flow to continue on OPA dependency failure.
- **Proposed change / exact file:** In `infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua`, remove the conditional early return. Always call the existing error response path using `config.unavailable_status`. Do not edit `schema.lua`, routes, or add authentication.
- **Exact behavior:** For either config value, encoding error, timeout, connection refusal, HTTP non-2xx (including 400/500), or malformed JSON exits with `unavailable_status` (default 503); the handler does not return nil/fall through to upstream. Valid 2xx decisions continue through the existing deny/decision logic unchanged.
- **Backward compatibility / risk:** `fail_open=true` remains syntactically accepted but no longer means fail-open. Existing deployments relying on outage pass-through will receive 503 instead. The checked-in route config does not set it; external deployments are not inventoried.
- **Acceptance:** A01 tests pass for both values and every dependency failure; no bypass branch remains.
- **Tests / command:** A02 matrix rows timeout, connection refused, HTTP 400, HTTP 500 and malformed JSON for false and true.
- **Dependencies:** Owner approves the outage behavior change; suitable local test runner/image is available.
- **Rollback:** Revert only the P06 A01 hunk in `handler.lua` after security review. Restoring the old branch restores an authorization bypass when `fail_open=true`; do not roll back automatically or without explicit security approval.
- **Out of scope:** changing status defaults, route configs, schema key, policy, or production settings.

### P06-A02 — Add handler regression tests

- **Priority / status:** P0-SEC / `APPROVED`.
- **AS-IS / evidence:** No Lua handler test file exists. Handler imports `cjson.safe` and `resty.http` and uses Kong request/response APIs.
- **Proposed change / exact file:** Add `infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua`. Stub `cjson.safe`, `resty.http`, and the required `kong` API with `package.preload`/globals; use Lua's built-in `assert` only. No new framework, package, root script or shared test infrastructure.
- **Acceptance:** Matrix below passes. The tests preserve current boolean/object decision outcomes and prove A01's failure behavior for both config values.
- **Runner:** Use host `lua` if installed. Otherwise, if `kong:3.10` is already cached, mount the test directory read-only into that image and run its `lua` command with `docker run --pull=never`; no image pull or service startup. If unavailable, report exactly `NOT RUN — TEST ENVIRONMENT UNAVAILABLE`.
- **Risk:** Stubs validate handler control flow, not real Kong/OPA networking. No E2E claim.
- **Rollback:** Remove only the new P06 test file if a test assumption is disproved; do not remove other test results or artifacts.
- **Out of scope:** deleting/changing boolean `result == true`; testing live policy allow.

### P06-A03 — Expand policy deny regression coverage

- **Priority / status:** P1 / `APPROVED`.
- **AS-IS / evidence:** `authz.rego` returns a default deny object; its test asserts only deny/status 403.
- **Proposed change / exact file:** Add cases in `infrastructure/gateway/opa/policies/authz_test.rego` for empty input, missing request fields and untrusted identity headers. Do not edit `authz.rego` unless COOK finds a specific existing defect and stops for a plan revision.
- **Acceptance:** Each proposed input still yields `allow:false` and deny status under the current policy. No allow rule is introduced.
- **Test / command:** `opa test infrastructure/gateway/opa/policies -v`; use host OPA or a cached, already-declared OPA image with `--pull=never`. If neither is available, report exactly `NOT RUN — TEST ENVIRONMENT UNAVAILABLE`.
- **Risk:** Tests prove only the checked-in policy, not an external bundle or authenticated identity flow.
- **Rollback:** Revert only added P06 test cases if the assertions do not reflect current policy behavior; keep policy default deny.
- **Out of scope:** policy allow behavior, auth integration, role/tenant rules not already implemented.

### P06-A04 — Correct Gateway README status

- **Priority / status:** P1 / `APPROVED`.
- **AS-IS / evidence:** README's flow states “Kong authentication”; current `kong.yml` has no auth plugin, identity route targets a skeleton, and route declarations do not prove API readiness.
- **Proposed change / exact file:** Update `infrastructure/gateway/README.md` only. Label facts as AS-IS, design as TO-BE, missing capability as GAP. State authentication is not demonstrated complete; identify identity route/backend mismatch; state that gateway routes do not prove backend API readiness or production-ready E2E.
- **Acceptance:** Every statement matches checked-in source; no new endpoint, route, or readiness claim.
- **Test / command:** Manual source cross-check and `git diff --check -- infrastructure/gateway`.
- **Risk:** Documentation mismatch may require a separate Auth/Identity owner action; do not resolve it by changing routes here.
- **Rollback:** Revert only the P06 README hunk if source cross-check identifies an inaccurate statement.
- **Out of scope:** route or service changes.

### P06-A05 — Verify route/admin/network regression without edits

- **Priority / status:** P1 / `APPROVED`.
- **AS-IS / evidence:** `kong.yml` defines existing identity/tenant/billing/notification routes. Compose maps Admin to `127.0.0.1` and does not publish OPA; container Admin listener is `0.0.0.0`.
- **Proposed action / files:** Read-only check of `infrastructure/gateway/kong/kong.yml` and `infrastructure/gateway/compose.yaml`; do not edit them.
- **Acceptance:** Existing routes, upstreams, plugins, ports and network are unchanged; Admin remains host-loopback-bound; OPA remains unpublished to host.
- **Test / command:** `docker compose --env-file infrastructure/gateway/.env.example -f infrastructure/gateway/compose.yaml config --quiet` plus targeted source/diff inspection. Compose parsing does not prove runtime reachability.
- **Risk:** Host firewall and Docker-network reachability remain unmeasured.
- **Rollback:** None; this task makes no file changes.
- **Out of scope:** topology/runtime/port changes.

Order: A01 and A02 are paired; A03 may proceed independently within its policy-test file; A04 and A05 are independent. One owner controls each file; no parallel agents are planned.

## 7. Dependencies and prerequisites

- Project owner approved this plan for A01–A05 on 2026-11-03. D01–D03 remain excluded.
- A01 changes outage behavior for `fail_open=true`; this must be accepted as an intentional security change.
- A02/A03 tests need a host runner or already cached images. At the last tool check, `docker` was available while host `lua`, `resty` and `opa` were not. Local image cache and runtime engine availability are unknown. No tool/image is to be pulled or installed for P06.
- Existing unrelated working-tree changes (including current `apps/web/**` edits/test results and docs) must be preserved. Recheck `git status` and scoped Gateway diffs before/after COOK.
- No Auth/Identity or external policy owner dependency is needed for candidate A01–A05 because identity authentication and boolean decision changes are explicitly excluded. Any discovered dependency pauses COOK for owner decision.

## 8. Testing and verification strategy

All tests below are `PROPOSED`; none have been run in PLAN R2. Matrix outcomes for `allow:true` and bare boolean are handler compatibility assertions with stub responses, not proof that current Rego policy grants access. Current policy has no allow rule.

| Scenario | `fail_open=false` expected | `fail_open=true` expected | Test target / status |
| --- | --- | --- | --- |
| OPA timeout | Fail-closed, unavailable status (default 503) | Same 503; no fall-through | Handler A02 / `PROPOSED` |
| Connection refused | Fail-closed, unavailable status (default 503) | Same 503; no fall-through | Handler A02 / `PROPOSED` |
| OPA HTTP 400 | Fail-closed, unavailable status (default 503) | Same 503; no fall-through | Handler A02 / `PROPOSED` |
| OPA HTTP 500 | Fail-closed, unavailable status (default 503) | Same 503; no fall-through | Handler A02 / `PROPOSED` |
| Malformed JSON | Fail-closed, unavailable status (default 503) | Same 503; no fall-through | Handler A02 / `PROPOSED` |
| Valid 2xx, missing decision/result | Deny (default 403) | Same deny (403) | Handler A02 / `PROPOSED` |
| Object `allow=false` | Deny (default 403) | Same deny (403) | Handler A02 / `PROPOSED` |
| Object `allow=true` | Preserve current handler continuation | Preserve current handler continuation | Stubbed handler compatibility test / `PROPOSED`; not a policy grant |
| Bare boolean `true` | Preserve current handler continuation | Preserve current handler continuation | Stubbed handler compatibility test / `PROPOSED`; D01 deferred |
| Bare boolean `false` | Deny (default 403) | Same deny (403) | Handler A02 / `PROPOSED` |
| Empty/incomplete input and spoofed identity fields | Policy denies; current forwarding list empty | Policy denies; current forwarding list empty | Rego A03 + handler input capture / `PROPOSED` |
| Admin bind and routes | Admin stays localhost; routes unchanged | Same configuration | Compose config/static review A05 / `PROPOSED`; runtime reachability not established |

**Commands for TEST (not to run during PLAN):**

```powershell
opa test infrastructure/gateway/opa/policies -v
lua infrastructure/gateway/kong/plugins/opa-authorizer/tests/handler_spec.lua
docker compose --env-file infrastructure/gateway/.env.example -f infrastructure/gateway/compose.yaml config --quiet
git diff --check -- infrastructure/gateway
```

If host Lua is unavailable, and only if `kong:3.10` is already cached, the isolated runner is:

```powershell
$pluginDir = (Resolve-Path 'infrastructure/gateway/kong/plugins/opa-authorizer').Path
docker run --rm --pull=never --mount "type=bind,source=$pluginDir,target=/work,readonly" --entrypoint lua kong:3.10 /work/tests/handler_spec.lua
```

For OPA, use host `opa` if installed. Otherwise, only if `openpolicyagent/opa:latest` from `.env.example` is already cached, run:

```powershell
$policyDir = (Resolve-Path 'infrastructure/gateway/opa/policies').Path
docker run --rm --pull=never --mount "type=bind,source=$policyDir,target=/policies,readonly" --entrypoint /opa openpolicyagent/opa:latest test /policies -v
```

Do not download an image. If Lua or OPA cannot run, record exactly `NOT RUN — TEST ENVIRONMENT UNAVAILABLE`; NOT RUN is not PASS. Do not use `docker compose down -v`, real data/secrets, production stack, or change Docker config.

## 9. Risks and mitigations

| Change | Risk | Mitigation |
| --- | --- | --- |
| A01 | Existing deployment with `fail_open=true` changes from proxy continuation to 503 during OPA outage. | Document semantic change; exercise both values across every dependency failure; this behavior change is included in the recorded owner approval. |
| A02 | Stubs can miss differences in live Kong/Resty behavior; no runner may be available. | Keep tests focused on handler logic; run in cached Kong image if available; report unavailable runner exactly, do not claim E2E. |
| A03 | Tests cover checked-in deny policy only; they do not prove external bundles. | No policy behavior change; retain explicit no-allow constraint. |
| A04 | README may expose route/backend mismatch needing another owner. | Document only; route changes remain deferred. |
| A05 | Static config cannot prove firewall or container reachability. | State limitation; do not alter topology without separate evidence/approval. |
| D01–D03 | Deferred issues may be mistaken for approved scope. | Keep them in a separate section and exclude their files/changes from COOK acceptance. |

## 10. Security acceptance criteria

- [ ] AC1: With `fail_open=false` and `true`, timeout, connection refused, HTTP 400/500, and malformed JSON terminate with configured `unavailable_status` (default 503); no failure branch falls through to upstream.
- [ ] AC2: Missing decision and object `allow=false` remain denied for both flag values; object `allow=true`, boolean `true`, and boolean `false` preserve current handler behavior. No decision-shape code changes under A01/A02.
- [ ] AC3: Rego regression tests confirm default deny for empty/incomplete and untrusted identity inputs; `authz.rego` gains no allow rule and is not modified without a separately evidenced bug/plan revision.
- [ ] AC4: Current config continues not to forward client-supplied identity headers to OPA; no identity/auth mechanism is introduced. Header spoofing remains classified as potential risk, not proven exploit.
- [ ] AC5: `kong.yml`, `compose.yaml`, existing routes, ports and network have no P06 diff; Admin host binding remains localhost and OPA has no published host port.
- [ ] AC6: README distinguishes AS-IS/TO-BE/GAP and makes no claim that Gateway authentication or production E2E is complete.
- [ ] AC7: TEST records truthful `PASS`, `FAIL` or exact `NOT RUN — TEST ENVIRONMENT UNAVAILABLE`; merge requires the critical A01/A02 regression checks to PASS in an allowed environment.

## 11. Rollback or recovery

Before COOK, record `git status --short --branch`, `git diff -- infrastructure/gateway`, and `git diff --cached -- infrastructure/gateway`; preserve all unrelated work. Roll back only P06-owned hunks/files:

- **A01:** revert only the handler change if required. This restores the `fail_open=true` outage bypass. Security review and explicit owner approval are required before restoring that behavior; never make it an automatic rollback.
- **A02/A03:** remove/revert only the new P06 test files/cases if invalid; do not remove other tasks' tests or untracked files.
- **A04:** revert only P06 README edits if factually wrong.
- **A05:** no rollback because configuration is read-only.

Do not use `git reset --hard`, `git clean`, blanket restore, or any operation that discards another task's work. If a needed rollback overlaps another owner's concurrent edit, stop and coordinate before editing.

## 12. Stage and merge gates

- **COOK authorization:** project owner approved A01–A05 and the plan status is `APPROVED`; D01–D03 remain untouched. Reconfirm branch/HEAD and scoped diffs before implementation.
- **Complete TEST:** run policy and handler regression checks in an allowed environment. A01/A02 security cases must PASS before merge consideration. If unavailable, report exact NOT RUN; that does not satisfy the merge gate.
- **Independent REVIEW:** a separate security reviewer checks the actual diff against this plan, especially no fail-open bypass, no decision-shape change, no route/network changes, no secrets, and no scope expansion.
- **Merge:** only after tests PASS, independent review approves, and the project owner separately authorizes integration. No merge/push/commit is authorized by this plan.

### Completion checklist

- [x] Project owner approved A01–A05; plan status updated to `APPROVED` on 2026-11-03.
- [ ] COOK changes only A01–A04 files; A05 is verification-only.
- [ ] No changes to `kong.yml`, `compose.yaml`, routes, network, schema, `authz.rego`, auth subsystem or external services.
- [ ] Security-critical tests PASS before merge consideration; NOT RUN is not PASS.
- [ ] Independent REVIEW and separate integration authorization are recorded.
