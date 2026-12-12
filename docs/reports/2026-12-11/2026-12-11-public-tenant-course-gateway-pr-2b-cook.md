# Cook: PR 2B — public Tenant/course gateway và HTTPS integration

- Task ID: `2026-12-11-public-tenant-course-gateway-pr-2b`.
- Status: **T0–T7 Cook complete locally; formal `$test` and `$review` remain**.
- Approved Plan: [PR 2B](../../plans/2026-12-11/public-tenant-course-pr-2b.md), approved by user 2026-12-12.
- Base: reviewed PR 2A branch `feat/public-tenant-course-contract` at `615b861ce0732df14193b18dfb12e6e5bb7dcfa5`; main merge-base `a5002d234f6655d39a2832fe1c40eac4e713825f`.
- Branch/worktree: `feat/public-tenant-course-gateway`, `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-tenant-course-gateway`.
- Runtime evidence: full isolated fixture report `.test-data/duy-tam-gateway-c3033ddacd20/report.json`, code tested through `671043065bb69929faa61903ac5a8d05ae0d751f`; working tree was dirty with only the final T7 docs at runtime. Controlled failure report `.test-data/duy-tam-gateway-9bf8c646ec98/report.json` at exact code `6710430`.

## Summary

Added a separate Kong service with four HTTPS-only GET/HEAD/OPTIONS routes, and expanded the pinned HTTPS fixture with a real production-mode Tenant service, a separate least-privilege Tenant database account, and fault/race probes. Real HTTPS checks login through Auth, read four Tenant/course operations, validate DTO/ACL/query/headers/raw paths, and prove revocation/dependency behavior. No FE activation, production deployment, Auth/OPA policy rewrite, production test hook or data/schema migration was added.

## Files changed by Plan task

| Plan task | Files | Result |
| --- | --- | --- |
| T0 | Approved Plan + task Scout/handoff imported to isolated branch; handoff records base/PR38 dependency | Branch created from fetched and verified PR 2A branch; main ancestry verified; original checkout and user files preserved |
| T1 | `infrastructure/gateway/kong/kong.yml`, `test/gateway-tenant-course-config.test.js`, `test/operations-config.test.js` | Four anchored route shapes, timeout/retry/HTTPS/path behavior; dashboard/document/Auth/private routes stay separate |
| T2 | `infrastructure/gateway/test/compose.yaml`, `mongo-init.js`, `mongo-fault.js`, `scripts/gateway-auth.mjs` | Tenant production runtime/app DB user, private service networks, readonly test/contract mounts, failpoint control; Node image build completes before Kong build |
| T3 | `test/helpers/gateway-https-client.mjs`, `test/gateway-tenant-course.e2e.mjs` | Raw request target and verified TLS, bounded response, real login + DB fixtures + all four schemas/roles/queries |
| T4 | `test/gateway-tenant-course.e2e.mjs`, `test/helpers/gateway-https-client.mjs` | Raw path, no-route vs 405, HTTPS-only, HEAD/OPTIONS/CORS/no-store/conditional validators and private/upstream-owner probes |
| T5 | `test/gateway-tenant-course-auth-probe.mjs`, `test/gateway-tenant-course.e2e.mjs`, fixture Compose/runner | Auth credential/protocol/down faults, appName-scoped Tenant DB fault, Tenant upstream down/timeout, OPA failure, committed/in-flight session/member/enrollment/assignment/role/tenant changes and recovery |
| T6 | `.github/workflows/gateway-auth.yml`, `.github/workflows/auth-features.yml`, `test/tenant-course-contract.test.js`, config tests, `scripts/gateway-auth.mjs` | Exact allowlist/config discovery, commit/image/phase evidence, redaction, normal and controlled-failure owned-project cleanup |
| T7 | `contracts/openapi/tenant-course.v1.yaml`, `infrastructure/gateway/README.md`, `services/tenant-service/README.md`, `docs/engineering/frontend-api-map.md`, ADR 0002, task docs | Gateway marker is `configured-pr-2b`; docs distinguish fixture/config from browser/deployment; exact runtime/test limits recorded |

## Commit checkpoints

Eight small local commits were created after their relevant checks/evidence:

| Commit | Purpose |
| --- | --- |
| `0eba34d` | Approve Plan and establish task artifacts |
| `852217a` | Configure four public Tenant/course routes |
| `45c9ef2` | Add isolated Tenant runtime and scoped database user |
| `064c08e` | Add raw HTTPS request client and fixture boundary assertions |
| `b6624e8` | Add real-session Tenant/course HTTPS E2E matrix |
| `9a07168` | Add live scope/race and dependency faults |
| `ac7305e` | Enforce CI scope, failure propagation, cleanup/evidence |
| `6710430` | Tighten private-route/no-forward and current-role assertions |

One full-run report recorded HEAD `6710430`. Documentation edits then changed only the planned README/contract metadata/API map/ADR files, with final static and whitespace checks rerun after those edits. The GitHub branch was not pushed.

## Verification run and evidence

| Check | Result |
| --- | --- |
| Scout static baseline before implementation | `node --test test/gateway-auth-config.test.js test/operations-config.test.js test/tenant-course-contract.test.js`: 17/17 pass |
| T1/T2 route/config checks | 15/15 pass, then 17/17 and final 22/22 across cumulative gateway/operations/contract static checks |
| Full `npm run test:gateway-auth` | **PASS**, 21 fixture phases; report `duy-tam-gateway-c3033ddacd20/report.json`: result PASS, cleanup PASS, secretScan PASS; separate generated Node/Kong image IDs recorded, no container/network/volume remained |
| Controlled failure `GATEWAY_TEST_ABORT_AFTER_PHASE=tenant-functional npm run test:gateway-auth` | Expected process exit 1 after emitting `INJECTED_FAILURE`; report `duy-tam-gateway-9bf8c646ec98/report.json` says result FAIL, cleanup PASS, secretScan PASS; exact project resources verified absent |
| `npm test` | **PASS**; includes shared/root, platform, Auth, actor delegation and public Tenant/course integration. Tenant suite: 15/15; public static subtests at that tested HEAD pass. Output saved to ignored `.test-data/pr2b-cook/node-tests.log` |
| `npm run typecheck` | **PASS** after `npm test` built shared workspaces; log `.test-data/pr2b-cook/typecheck.log` |
| Focused operations Node regression | **PASS 4/4**: reporting policy, personal library context, dashboard composition, management reference. Log `.test-data/pr2b-cook/operations-targeted.log` |
| `npm run gateway:auth:check` + `openssl version` | **PASS**; Docker/Compose available; OpenSSL 3.0.2 |
| OPA policy | **PASS** using the pinned OPA fixture image (`opa test /policies`); host OPA CLI is absent |
| Final static command | `node --test test/gateway-auth-config.test.js test/gateway-tenant-course-config.test.js test/operations-config.test.js test/tenant-course-contract.test.js`: **22/22 pass** |
| `node --check` for new/changed JS runners | **PASS** |
| `git diff --check` | **PASS** |

The first real runtime attempt exposed a test assumption: `/api/v1/tenants/./` is normalized by Kong to a trailing-slash path and returns no route. That specific spelling is now asserted as no-route; only observed normalized aliases that resolve to a public shape are required to authenticate and enforce Tenant ACL. A later fixture run caught a test probe/IP collision; the probe now uses a dedicated static IP. These were isolated test/expectation changes; the final complete fixture run passed.

Earlier full fixture attempts recorded in `.test-data` include FAIL results during those fixes; they are historical evidence, not the final result. The final PASS and controlled-failure report are separately named above. Runtime logs are sanitized and contain no passwords, cookies, JWTs or control token.

## Plan tasks and outstanding work

- T0–T7 implemented and locally verified. The 22 ACs still require formal `$test` mapping and independent `$review`; no AC is marked accepted by Cook alone.
- PR #38 is still **OPEN/unmerged/BLOCKED** on main `a5002d2`; current required checks were Auth SUCCESS, existing Gateway Auth SUCCESS, Operations FAILURE. Operations failure is inherited Python (523 pass, 2 fail, 2 skip), not fixed or hidden here.
- Local branch intentionally stacks on fetched/reviewed 2A because PR #38 is not merged. No source change on main, no push, no PR creation, no merge/deploy. Before publication into main, merge must contain 2A and diff must be rebased/integrated so only PR 2B changes remain.
- Actual browser/SameSite behavior, FE adapter/live activation, deployed ingress/TLS, production performance/scale remain outside this Cook evidence.

## Known limitations for `$test`

1. Re-read actual diff and run full suite on final documentation/config contract marker state. Node/static/typecheck passed as stated; Docker full suite was run before the final documentation-only edits.
2. Map AC1–AC12 individually, including branch/base publication gate as blocked/pending and the unchanged remote Operations failure as inherited.
3. Inspect latest final `report.json`, phase list, commit/dirty capture, secret scan and exact-project resource cleanup; do not use earlier failed-run artifacts as final evidence.
4. Confirm Auth workflow's actual shell scope script accepts all new paths and rejects unrelated Tenant/OPA/auth scope; 2B static tests exercise the real allowlist logic.
5. Keep final status distinct from browser/deployment readiness. No FE build was needed or claimed.
