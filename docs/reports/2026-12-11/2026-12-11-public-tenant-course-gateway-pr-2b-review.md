# Review: PR 2B — public Tenant/course gateway và HTTPS integration

- Task ID: `2026-12-11-public-tenant-course-gateway-pr-2b`.
- Date: 2026-12-12.
- Decision: **APPROVE WITH CONDITIONS**.
- Scope: actual diff from reviewed 2A base `615b861` through HEAD `6710430`, plus current unstaged and untracked files in `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-tenant-course-gateway`.
- Read-only review: no implementation files changed. The only writes from this stage are this report and the appended handoff section.

## Summary

The configured Kong routes are limited to the four planned Tenant/course read shapes and leave session and current ACL decisions with Auth/Tenant. The isolated fixture uses separate app database credentials, a fixture-only fault/race probe that forwards identity checks to real Auth, and bounded raw HTTPS requests. I found no Critical or High issue in the route, tenant authorization, fault, CI allowlist, or contract changes. The local Test evidence is strong and the targeted gateway/contract tests were rerun during review (8/8 passed).

One Low confirmed defect remains in the runner's invalid controlled-failure configuration path. Before this branch is published, fix that path and satisfy the approved base/remote-CI gate: PR #38 is still OPEN/BLOCKED, `origin/main` remains `a5002d2`, and the 2B branch has no remote CI result.

## Findings

### R1 — Low — Confirmed defect: invalid abort setting bypasses cleanup

- **Location:** `scripts/gateway-auth.mjs:70-84`.
- **Finding:** The runner writes the generated `.env`, private key and certificate before validating `GATEWAY_TEST_ABORT_AFTER_PHASE`. An unsupported value throws at line 84 before entering the `try/finally` that writes evidence and cleans resources.
- **Impact:** A typo or inherited invalid environment value leaves generated credentials and TLS files in the ignored `.test-data/duy-tam-gateway-*` directory, with no final report or runner cleanup. The valid controlled-failure probe does not cover this setup-time rejection.
- **Evidence:** Lines 70-79 create the secret-bearing files; line 84 throws; the protected `try/finally` begins later. This path is introduced by the new abort-phase validation. Existing pre-try setup failures are outside this finding.
- **Recommendation:** Validate the abort setting before creating the project directory or secrets, or move setup under cleanup protection. Add a focused regression check that an invalid setting leaves no generated fixture directory.

No other confirmed defect or scope violation was found. The existing Operations CI failure is inherited from unmerged 2A and is not attributed to this diff.

## Acceptance criteria

| Criterion | Review status | Evidence / remaining condition |
| --- | --- | --- |
| AC1 Base/dependency and checkpoint history | **PARTIAL** | Dedicated branch/worktree and eight small commits are present. Publication requires 2A on fresh main and a 2B-only diff; not yet met. |
| AC2 Exact routing | **PASS** | Kong configuration and real HTTPS suite cover four exact read shapes, methods, timeouts, no retries, and legacy/private route ownership. |
| AC3 Raw path/query | **PASS** | Raw HTTPS client preserves request targets; fixture tests malformed/encoded/canonicalized paths and strict query validation with ownership assertions. |
| AC4 Contract/data | **PASS** | Contract checks and real service fixtures validate all four schemas, filtering/pagination, private-field projection and search boundaries. |
| AC5 Current ACL | **PASS** | Real Auth sessions and Tenant data cover roles, tenant/course scope, and committed/in-flight membership, role, enrollment and assignment changes. |
| AC6 HTTP semantics | **PASS** | GET/HEAD/OPTIONS, CORS, no-store, conditional headers, cookie boundaries, body/method behavior and preflight dependency behavior are covered. |
| AC7 Fault classification | **PASS** | Auth, Tenant DB and gateway-upstream faults are isolated and recovery is tested; the fixture also checks the Mongo-down distinction. |
| AC8 OPA/compatibility | **PASS** | Existing fail-closed OPA routes remain, new reads work with OPA down, and Auth/dashboard/document ownership regressions pass. |
| AC9 Fixture isolation | **PASS** | Distinct app DB users, cross-DB denial, internal networks, no published ports, TLS verification and readonly mounts are checked. |
| AC10 Resource/evidence | **CONDITIONAL** | Normal and valid controlled-failure runs clean up and pass secret scans. R1 leaves invalid abort-setting setup outside cleanup protection; fix before publication. |
| AC11 Regression/CI | **PARTIAL** | Local `npm test`, typecheck, focused regression, static CI scope checks and Docker gateway suite pass. Remote CI for this unpushed branch is absent; PR #38's Operations check remains FAILURE. |
| AC12 Handoff/readiness | **PASS** | Contract/docs correctly distinguish configured fixture evidence from browser/SameSite, frontend activation and deployment readiness. |

## Test evidence assessment

The Test report records `npm test`, `npm run typecheck`, targeted Operations (4/4), static routing/contract/scope tests (22/22), and the isolated gateway fixture (21 phases) as passing. The review reran `node --test test/gateway-tenant-course-config.test.js test/tenant-course-contract.test.js` (8/8 passed) and inspected the underlying route, fixture, probe, workflow and runner code. The controlled failure intentionally exits nonzero and its report confirms cleanup; it does not cover the invalid-setting setup path in R1.

No frontend build is applicable to this gateway-only change. Browser/SameSite, deployment, production load and remote CI remain unverified. The host lacks OPA CLI, but the pinned fixture image ran OPA checks successfully.

## Remaining conditions and next action

1. Fix R1 and run the relevant static/fixture cleanup checks again.
2. Before push/PR into main, wait for PR #38 to merge, sync fresh `main`, integrate the branch so the diff contains only 2B, and rerun affected tests. Remote CI must then run on the published head; the inherited required Operations failure must be resolved through the approved project process.

After those conditions, the branch is suitable for acceptance. This review does not authorize push, PR creation, merge, or deployment.

## Review follow-up — 2026-12-12 — Cook fix `bb8c443`

### Summary

The previous R1 path is closed: invalid `GATEWAY_TEST_ABORT_AFTER_PHASE` values are rejected before Docker checks, fixture-directory creation, or secret generation, and the static ordering regression passed. The current Cook fix also makes the Auth `slow` fault a header-level timeout; the Test run passed all 21 gateway phases and the focused review rerun passed 8/8.

One residual setup-cleanup defect remains before publication. It is separate from the invalid-abort-value path and is visible in the current implementation.

### Findings

#### R2 — Low — Confirmed defect: setup failures can leave generated credentials

- **Location:** `scripts/gateway-auth.mjs:52-81`.
- **Finding:** The runner creates the project directory and secret-bearing `.env` at lines 52–73, then writes the TLS key/certificate and changes permissions at lines 74–81, before entering the `try/finally` at line 123. Any filesystem error, missing/unusable OpenSSL binary, unsupported `-addext`, or `chmod` failure exits without the report/cleanup path.
- **Impact:** A setup-time failure can leave `.test-data/duy-tam-gateway-<id>/.env`, `key.pem`, or `cert.pem` containing generated credentials without a sanitized report or cleanup attempt. This violates the plan's failed-run cleanup/evidence boundary even though normal and controlled phase failures clean up correctly.
- **Evidence:** The current line ordering is directly visible in the runner. The existing controlled-failure test begins only after the `try` block and cannot exercise these setup failures.
- **Recommendation:** Put fixture-directory/secret/TLS setup inside a cleanup-protected scope, or add an outer setup cleanup that removes only the generated directory on failure and records a redacted failure report. Add a deterministic regression using an invalid `OPENSSL_BIN` or equivalent setup failure, and verify no generated fixture directory remains.

No Critical or High finding was found. The prior R1 invalid-abort defect is fixed; the remote Operations failure remains inherited from unmerged PR #38.

### Acceptance review

| Criterion | Status | Evidence / condition |
| --- | --- | --- |
| AC1 Base/dependency | **PARTIAL** | Dedicated 2A-based branch and checkpoint history are present; fresh-main/2A merge publication gate is still pending. |
| AC2–AC9 | **PASS** | Current diff, static checks, Test evidence, and real HTTPS fixture cover routing, raw targets, DTO/ACL, HTTP semantics, faults/OPA, and isolation. |
| AC10 Resource/evidence | **CONDITIONAL** | Normal and valid controlled-failure runs pass cleanup/secret scan; R2 leaves setup-time failures outside that protection. |
| AC11 Regression/CI | **PARTIAL** | Local build/test/typecheck/static/fixture checks pass; no remote CI for this unpushed branch and PR #38 retains its inherited Operations failure. |
| AC12 Handoff/readiness | **PASS** | Contract/docs/handoff distinguish configured fixture evidence from browser, FE, deployment and performance gates. |

### Decision

**APPROVE WITH CONDITIONS.** Address R2, rerun the setup-failure regression plus the relevant static and gateway cleanup checks, then satisfy the existing fresh-main/2A merge and remote-CI publication conditions. This review remains read-only and does not authorize push, PR creation, merge, or deployment.

## Cook response to R2 — 2026-12-12

R2 was addressed by moving generated `.env`/TLS setup into `prepareGatewayFixture()` with cleanup on setup errors and protection against deleting a path the current run did not create. A deterministic missing-OpenSSL test passed; focused checks passed 18/18 and a full 21-phase gateway run passed with cleanup/secret scan. See [R2 Cook report](2026-12-11-public-tenant-course-gateway-pr-2b-r2-cook.md). A refreshed Review is still needed to close the finding formally.

## Review follow-up — 2026-12-12 — Cook fix `8e3fcf6`

### Summary

The current review covers the committed diff `615b861..8e3fcf6` and the unstaged/untracked worktree changes, including the T7 contract metadata and documentation updates. The approved Plan scope is preserved: four read-only HTTPS route shapes, isolated real-service fixture, fault/recovery evidence, CI scope checks, and truthful handoff metadata. I found no new confirmed defect, authorization-boundary issue, or unplanned implementation change.

The prior setup-cleanup finding R2 is closed. `prepareGatewayFixture()` creates only a new fixture directory and removes it if OpenSSL/write/permission setup fails; the focused regression exercises a missing OpenSSL binary. R1 also remains closed: abort-phase validation occurs before Docker preflight or fixture creation. The final static/config/contract suite passed 23/23; this review independently reran the gateway config and contract tests, 9/9, and checked committed and worktree whitespace.

### Findings

No open Critical, High, Medium, or Low code finding.

The Docker build still emits a non-fatal BuildKit `InvalidDefaultArgInFrom` warning for the Kong Dockerfile. The configured Compose build supplies `KONG_BASE_IMAGE` and completed successfully; this review found no current fixture failure from that warning.

### Acceptance criteria

| Criterion | Review status | Evidence / remaining condition |
| --- | --- | --- |
| AC1 Base/dependency and checkpoint history | **PARTIAL** | The local branch is based on reviewed 2A `615b861` and contains the planned checkpoints. Live `main` is still `a5002d2`; PR #38 is OPEN/BLOCKED, so fresh-main integration and a 2B-only publication diff remain outstanding. |
| AC2 Exact routing | **PASS** | Reviewed all four Kong routes, allowed methods/protocol, timeouts/retries and no-plugin boundary; runtime fixture covers exact/private/prefix/suffix cases and legacy ownership. |
| AC3 Raw path/query | **PASS** | The HTTPS client passes raw request targets without `URL` normalization or redirects; real fixture tests malformed, encoded, canonicalized and duplicate-query cases against owner/ACL outcomes. |
| AC4 Contract/data | **PASS** | The contract test and real fixture validate all four response schemas, pagination/search/status, authorization scope and private-field canaries. |
| AC5 Current ACL | **PASS** | Real Auth sessions and Tenant data cover role/tenant/course scope plus in-flight membership, role, enrollment, assignment, tenant-status and session-revocation changes. |
| AC6 HTTP semantics | **PASS** | GET/HEAD/OPTIONS, CORS, no-store, validators, body/method denial, cookie handling and dependency-independent preflight are covered. |
| AC7 Fault classification | **PASS** | Auth credential/protocol/transport, Tenant DB failpoint, Kong upstream refusal/timeout, outage recovery and Mongo-down cases are implemented and passed. |
| AC8 OPA/compatibility | **PASS** | New reads remain available under the expected scope while OPA is down; legacy fail-closed behavior and related Operations routes are covered. |
| AC9 Fixture isolation | **PASS** | Separate runtime DB users and cross-DB denial, internal networks, no published ports, readonly mounts, and verified TLS are checked. |
| AC10 Resource/evidence | **PASS** | Builds run sequentially; response, timeout and barrier bounds are explicit; normal and injected-failure reports show cleanup and secret scans passing. R1/R2 setup paths are covered by regression checks. |
| AC11 Regression/CI | **PARTIAL** | Local Node, typecheck, focused Operations, static/scope and full gateway checks passed. No remote CI has run for this unpushed branch. PR #38 still has its inherited Operations FAILURE; Auth and Gateway checks are SUCCESS. |
| AC12 Handoff/readiness | **PASS** | The configured marker and docs describe the actual gateway fixture evidence and explicitly leave browser/SameSite, live FE and deployment as separate gates. |

### Test evidence and remaining risks

The latest Test report verifies HEAD `8e3fcf6`, records a successful 21-phase fixture run and a controlled failure after `tenant-functional`, with `cleanup=PASS` and `secretScan=PASS` in both reports. Review reran `node --test test/gateway-tenant-course-config.test.js test/tenant-course-contract.test.js` (**9/9 PASS**) and `git diff --check 615b861..HEAD`, `git diff --check`, and `git diff --cached --check` (**PASS**). The worktree status still contains the expected T7 unstaged edits and untracked task reports; no implementation files were written during this Review.

Read-only GitHub checks confirm live `main` remains `a5002d234f6655d39a2832fe1c40eac4e713825f`. PR #38 remains OPEN/BLOCKED at head `615b861`, with Operations FAILURE and Auth/Gateway SUCCESS. Remote CI for this branch, fresh-main integration, browser/SameSite, live FE, deployment and production performance remain unverified. These are publication or downstream gates, not findings in the tested local route implementation.

### Decision

**APPROVE WITH CONDITIONS.** The implementation and the closed R1/R2 fixes are acceptable on the current local stack, with no open code finding. Before publishing into `main`, wait for 2A to merge, sync and integrate fresh `main`, verify the diff contains only 2B, commit the remaining approved T7 work, and run remote CI on the resulting head. The inherited PR #38 Operations failure must be resolved through the project's normal process. This decision does not authorize push, PR creation, merge, or deployment.
