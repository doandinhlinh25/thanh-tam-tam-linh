# Test report: PR 2B — public Tenant/course gateway và HTTPS integration

- Task ID: `2026-12-11-public-tenant-course-gateway-pr-2b`.
- Date: 2026-12-12.
- Overall status: **PARTIAL**.
- Reason: all local static, Node, typecheck, focused Operations, and isolated Docker/Kong/Auth/Tenant/Mongo checks passed on the current branch. Publication and remote-PR checks remain pending because PR #38 (2A) is still open and blocked; browser/SameSite and production deployment are explicitly outside this change.

## Scope, base and actual diff

- Worktree: `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-tenant-course-gateway`.
- Branch: `feat/public-tenant-course-gateway`.
- Tested HEAD: `671043065bb69929faa61903ac5a8d05ae0d751f` (`6710430`).
- Local dependency base: reviewed 2A at `615b861`; live `origin/main` is `a5002d234f6655d39a2832fe1c40eac4e713825f` (`a5002d2`).
- The branch contains the eight small implementation/checkpoint commits listed in the Cook report. At the pre-report test snapshot there were no staged changes. The remaining unstaged files were the planned T7 contract/docs/script metadata edits: `contracts/openapi/tenant-course.v1.yaml`, the ADR, frontend API map, gateway and Tenant READMEs, `scripts/gateway-auth.mjs`, and `test/tenant-course-contract.test.js`; the Cook report was the only untracked task artifact. This report and the appended Test handoff are the only artifacts added after that snapshot.
- `git diff --check` passed. The full branch diff against `origin/main` is the reviewed 2A stack plus the planned 2B files; it is not yet a publication-ready main diff because 2A has not merged.

## Commands and evidence

| Check | Result and evidence |
| --- | --- |
| `node --test test/gateway-auth-config.test.js test/gateway-tenant-course-config.test.js test/operations-config.test.js test/tenant-course-contract.test.js` | **PASS**, 22/22. Exact routes, private-route isolation, fixture boundaries, CI scope, and contract marker all pass. |
| `npm run gateway:auth:check` | **PASS**. Docker/Compose preflight accepted. |
| `node --check scripts/gateway-auth.mjs && node --check test/gateway-tenant-course.e2e.mjs && node --check test/gateway-tenant-course-auth-probe.mjs` | **PASS**. |
| `git diff --check` | **PASS**. |
| `npm test` | **PASS**. Build completed first; root/static 33, common 4, HTTP 1, platform 15, Auth 41, actor-delegation 9, and Tenant/course 7 + 9 + 15 tests all passed. |
| `npm run typecheck` | **PASS** for all Node workspaces after the build. |
| `node --import tsx --test --test-concurrency=1 --test-name-pattern='reporting policy\|personal library context\|dashboard composes\|management reference' test/operations.integration.ts` | **PASS**, 4/4 targeted legacy Operations regressions. |
| `npm run test:gateway-auth` | **PASS**. Current report: `.test-data/duy-tam-gateway-0d5d98583547/report.json`; result `PASS`, cleanup `PASS`, secret scan `PASS`, commit `6710430`, `dirty=true` (the planned T7 edits were present). All 21 phases passed: gate, functional, rate-client1, client-ips, tenant-functional, tenant-http, tenant-save-session, tenant-auth-down, tenant-recovery, tenant-upstream-down, tenant-recovery, tenant-races, tenant-auth-faults, tenant-db-faults, tenant-recovery, opa-down, tenant-opa-down, faults, tenant-upstream-faults, tenant-recovery, mongo-down. |
| `GATEWAY_TEST_ABORT_AFTER_PHASE=tenant-functional npm run test:gateway-auth` | **EXPECTED CONTROLLED FAILURE** (exit 1). Report `.test-data/duy-tam-gateway-117454ae6ece/report.json` records `controlledFailureAfter=tenant-functional`, injected failure, cleanup `PASS`, and secret scan `PASS`. |
| Exact-project cleanup inspection | **PASS**. `docker ps -a`, `docker network ls`, and `docker volume ls` filtered by both generated Compose project labels returned no resources. |
| OPA | **PASS** through the pinned fixture image during the gateway run (`opa-down`/`tenant-opa-down` and policy gate). Host `opa` CLI is absent; this is an environment limitation, not a skipped fixture check. |
| `openssl version`, Docker and Compose versions | **PASS**: OpenSSL 3.0.2, Docker Engine 29.8.1, Docker Compose v5.5.1. |

The final Docker run built the shared Node image before the Kong image and used the production Auth/Tenant runtime, isolated Mongo replica-set credentials, raw HTTPS targets, real login sessions, ACL/race changes, and independent Auth/Tenant/OPA/upstream faults. No production deployment or browser was used.

## Acceptance criteria

| Criterion | Status | Evidence / limitation |
| --- | --- | --- |
| AC1 Base/dependency and checkpoint history | **PARTIAL** | Local 2A dependency, main comparison, dedicated worktree, preserved user work, and eight checkpoint commits verified. Publication subgate is pending until 2A merges into fresh main and the 2B diff is re-integrated. |
| AC2 Exact routing | **PASS** | Static 22/22 plus full gateway phases cover four HTTPS read shapes, methods, IDs, writes, private paths, prefix/suffix boundaries, and legacy ownership. |
| AC3 Raw path/query | **PASS** | Raw HTTPS client and `tenant-http`/functional phases preserve target bytes, duplicate/encoded query cases, canonicalization observations, and owner/ACL assertions. |
| AC4 Contract/data | **PASS** | Contract static checks, all four real payloads, strict filters/search/NUL handling, pagination/ordering, and private-field/canary assertions passed. |
| AC5 Current ACL | **PASS** | Real Auth/Tenant sessions, role/tenant/course/status matrix, committed and deterministic in-flight revocations, and fresh membership checks passed. |
| AC6 HTTP semantics | **PASS** | GET/HEAD/OPTIONS, cookie/CORS/no-store/conditional handling, body rejection, method separation, and dependency-independent preflight passed in the fixture. |
| AC7 Fault classification | **PASS** | Auth credential/protocol/transport, Tenant DB appName failpoint, Kong-to-Tenant outage/timeout, recovery, and Mongo-down status classification passed. |
| AC8 OPA/compatibility | **PASS** | Legacy OPA deny/fail-closed behavior, new Tenant reads with OPA down, dashboard/document/Auth ownership, and focused Operations regressions passed. |
| AC9 Fixture isolation | **PASS** | Separate Tenant/Auth DB credentials, cross-DB denial, private networks/no published ports, readonly mounts, TLS CA verification, and no runtime root credential passed. |
| AC10 Resource/evidence | **PASS** | Sequential image builds, bounded raw responses/deadlines, retries disabled, barrier-driven races, normal cleanup, controlled-failure cleanup, and secret scans passed. |
| AC11 Regression/CI | **PARTIAL** | All local Node/typecheck/targeted/full fixture checks and exact CI scope checks passed. Remote branch CI was not run because this branch was not pushed. PR #38's existing Operations check remains inherited `FAILURE` (Python 523 pass/2 fail/2 skip); it was not changed or hidden here. |
| AC12 Handoff/readiness | **PARTIAL** | Contract marker and docs describe configured fixture evidence and preserve explicit FE/browser/deployment gates. Browser cookie/SameSite, live FE adapter, deployed ingress/TLS, and production performance remain unverified by scope. |

## Failures, regression analysis and gaps

The controlled-failure command intentionally exits nonzero to verify `finally` cleanup; it is evidence for AC10, not an implementation failure. The final normal run has no failed phase. Historical failed fixture artifacts from earlier Cook iterations are retained under ignored `.test-data` only as development history and are not used as final evidence.

The remote Operations failure belongs to the unmerged 2A PR and was observed before this branch; no Python/Java/Chat/Retrieval code or expected hash was modified. It remains a publication blocker to be resolved by its owner or by the approved main integration process.

Checks not run: remote CI for this unpushed branch, browser/SameSite behavior, deployed gateway/TLS, and production load/performance. The host lacks the OPA executable, but the pinned OPA container path ran successfully. No frontend package check was needed because `apps/web` remains an empty/planned surface and this PR contains no FE source.

## Recommendation

Proceed to **`$review`** for an independent diff/review pass. Before push or PR creation, wait for PR #38 to merge, sync fresh `main`, integrate this branch so only 2B changes remain, rerun the affected checks, and then run remote CI on the published head.

## Test follow-up — 2026-12-12 — Cook fix `bb8c443`

The verification below was run after `bb8c443 test(gateway): stabilize Tenant Auth timeout fault`, with the pre-existing T7 metadata/docs changes still present and unstaged.

| Check | Result and evidence |
| --- | --- |
| `npm run gateway:auth:check` | **PASS**. Docker 29.8.1, Compose 5.5.1, OpenSSL 3.0.2. |
| Static/config/contract suite | **PASS, 22/22** with `gateway-auth-config`, `gateway-tenant-course-config`, `operations-config`, and `tenant-course-contract`. |
| Syntax and whitespace | **PASS**. `node --check` for runner/probe/E2E and `git diff --check`. |
| `npm test` | **PASS**. Sequential build plus root 33, common 4, HTTP 1, platform 15, Auth 41, actor delegation 9, and Tenant/course 7 + 9 + 15 tests. |
| `npm run typecheck` | **PASS** for all Node workspaces. |
| Focused Operations regression | **PASS, 4/4** for reporting policy, personal library context, dashboard composition, and management reference. |
| `npm run test:gateway-auth` | **PASS**, all 21 phases. Report `.test-data/duy-tam-gateway-b95972ca86b1/report.json`: `result=PASS`, `cleanup=PASS`, `secretScan=PASS`; `tenant-auth-faults` passed. |
| `GATEWAY_TEST_ABORT_AFTER_PHASE=tenant-functional npm run test:gateway-auth` | **EXPECTED CONTROLLED FAILURE**, exit 1. Report `.test-data/duy-tam-gateway-22cf1a101838/report.json`: `result=FAIL`, `controlledFailureAfter=tenant-functional`, injected failure recorded, `cleanup=PASS`, `secretScan=PASS`. |
| Exact-project resources | **PASS**. No containers, networks, or volumes remained for the controlled-failure project. |

The intermittent Auth-fault symptom from the previous run did not reproduce after the fixture correction; the current full run reached `tenant-auth-faults` successfully. The controlled failure is intentional and is not counted as an implementation failure.

### Acceptance status after follow-up

- **PASS:** AC2–AC10. Static, Node, typecheck, focused Operations, full HTTPS fixture, fault/recovery, cleanup, and secret-scan evidence all ran on the current Cook fix.
- **PARTIAL:** AC1, because 2A is still not merged into fresh `main` and the 2B-only publication diff has not been established.
- **PARTIAL:** AC11, because local CI-scope checks pass but this branch has no remote CI run; PR #38 still carries the inherited Operations failure.
- **PARTIAL:** AC12, because browser/SameSite behavior, live FE integration, deployed ingress/TLS, and production performance remain outside this local fixture verification.

Overall status remains **PARTIAL**, with no new implementation failure. Next stage: **`$review`**.

## Test follow-up — 2026-12-12 — Cook fix `8e3fcf6`

This rerun verifies current HEAD `8e3fcf62d2fcfcb87611f795dbafb1587450e108` (`8e3fcf6`). The pre-existing T7 metadata/docs/script edits remained unstaged and were preserved. The gateway runner recorded `dirty=true` in both reports.

| Check | Result and evidence |
| --- | --- |
| `npm run gateway:auth:check && openssl version && docker version --format '{{.Server.Version}}' && docker compose version --short` | **PASS**. Docker 29.8.1, Compose 5.5.1, OpenSSL 3.0.2. |
| `node --test test/gateway-auth-config.test.js test/gateway-tenant-course-config.test.js test/operations-config.test.js test/tenant-course-contract.test.js` | **PASS, 23/23**. Includes the deterministic missing-OpenSSL fixture-setup cleanup regression. |
| `node --check` for runner, Tenant config test, E2E and Auth probe; `git diff --check`; `git diff --cached --check` | **PASS**. |
| `npm test` | **PASS**, exit 0. Sequential workspace build and suites: root/static 34, common 4, HTTP 1, platform 15, Auth 41, actor delegation 9, and Tenant/course 7 + 9 + 15. |
| `npm run typecheck` | **PASS** for all Node workspaces. |
| Focused Operations regression (`reporting policy`, `personal library context`, `dashboard composes`, `management reference`) | **PASS, 4/4**. |
| `npm run test:gateway-auth` | **PASS**, all 21 phases. Report `.test-data/duy-tam-gateway-bc3fd980a74e/report.json`: `result=PASS`, `cleanup=PASS`, `secretScan=PASS`, current commit recorded. |
| `GATEWAY_TEST_ABORT_AFTER_PHASE=tenant-functional npm run test:gateway-auth` | **EXPECTED CONTROLLED FAILURE**, exit 1 after `tenant-functional`. Report `.test-data/duy-tam-gateway-9e9a69ecb924/report.json` records `INJECTED_FAILURE`, `cleanup=PASS`, and `secretScan=PASS`. |
| Exact project resource inspection | **PASS**. No matching containers, networks, or volumes remained after the injected failure. |

The normal fixture completed gateway routing, Auth/Tenant session and ACL checks, independent fault/recovery paths, race checks, and Mongo-down classification. The controlled nonzero result is intentional evidence for failure cleanup, not an implementation test failure. Kong image build emitted a BuildKit `InvalidDefaultArgInFrom` warning while the configured build completed and fixture passed.

### Acceptance status after follow-up

- **PASS:** AC2–AC10, including routing, payload/ACL, HTTP semantics, faults and recovery, fixture isolation, resource bounds, cleanup, and secret scan, based on current local runs.
- **PARTIAL:** AC1, pending 2A merge into fresh `main` and confirmation of a 2B-only publication diff.
- **PARTIAL:** AC11, because the branch has no remote CI run; PR #38 still carries the inherited Operations failure.
- **PARTIAL:** AC12, because browser/SameSite, live FE integration, deployed ingress/TLS, and production performance remain outside local fixture coverage.

Overall status remains **PARTIAL**. No new implementation failure was found. Recommended next stage: **`$review`**. Do not publish until the existing fresh-main/2A integration gate is satisfied.
