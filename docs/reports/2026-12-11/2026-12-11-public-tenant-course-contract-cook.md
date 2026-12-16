# Cook: PR 2A — public Tenant/course reads

- Date: 2026-12-11. Owner: Codex, single owner, no parallel agents.
- Status: DONE T0–T8; formal `$test` / `$review` are the next stages.
- Approved [Plan](../../plans/2026-12-11/public-tenant-course-pr-2a.md),
  [handoff](../../handoffs/2026-12-11-public-tenant-course-contract.md),
  [ADR](../../decisions/0002-public-tenant-course-read-boundary.md).
- Branch: `feat/public-tenant-course-contract` in the isolated `-tenant-course`
  worktree. Base/fresh GitHub main: `a5002d234f6655d39a2832fe1c40eac4e713825f`.
  Remote main rechecked during completion, unchanged. Original dirty main and
  other worktrees were preserved. No push, PR, merge or deployment for PR 2A.
- Runtime checked locally: Node v24.14.0, npm 11.9.0, MongoDB 7.0.24 replica set.
  Workflow config uses Node 22; remote CI has not run for these local commits.

## Implemented behavior

Four versioned authenticated Tenant/course reads now return minimal explicit
DTOs in the shared ApiResponse. HEAD uses the same enforcement without a body;
OPTIONS is anonymous configured-origin preflight. Direct unsupported methods
return safe 405 without mutations. The isolated router handles exact operation
shapes before the legacy global parser/CORS, preserving dashboard/admin/internal
routing. No public gateway routes were added.

Auth provides identity/session binding, Tenant owns active membership and
course policy. Owner/admin reads include nondeleted draft/archived courses;
lecturer/student reads require active assignment/enrollment scope. Platform role
does not bypass membership. Rows/count are filtered before pagination. Query/path
and declared request bodies are strictly validated after authentication; selector
headers, raw Mongo metadata and private account/assignment fields are not trusted
or serialized. SESSION_INVALID, scoped 404 and dependency/protocol errors remain
distinct.

The coordinator reads an initial Tenant snapshot, rechecks Auth binding and runs
a fresh whole-query snapshot. Only the final rows/count/role can be returned.
Snapshots are read-only, short-lived transactions against the Tenant database;
joins are server-side, cursors/session/timers are cleaned up. Budget is monotonic
8s with Auth capped at 3s/call and driver/query timeout based on remaining budget.
There is no atomic transaction spanning Auth/Tenant, no cached authorization and
no cross-request pagination snapshot.

## File-to-task mapping

Paths below are relative to the repository root. Every implementation change is
within the approved scope; no dependencies, lockfile, schema, indexes or migrations
were changed.

| Files | Task | Purpose |
| --- | --- | --- |
| `contracts/openapi/tenant-course.v1.yaml` | T1 | GET/HEAD/OPTIONS, queries, closed DTO/envelopes/errors, pending gateway gate |
| `contracts/examples/tenant-course.v1.json` | T1 | Valid/empty/filtered/error response fixtures |
| `test/helpers/tenant-course-contract.cjs` | T1/T6 | Test-only local refs/schema subset and pagination assertions |
| `test/tenant-course-contract.test.js` | T1/T7 | Contract/examples and real npm/CI scope-discovery checks |
| `docs/decisions/0002-public-tenant-course-read-boundary.md` | T1/T8 | Approved Tenant-owned read authorization and gateway boundary |
| `services/tenant-service/configs/public-tenant-course.config.ts` | T2 | Methods, limits, roles/statuses and safe error constants |
| `services/tenant-service/dto/request/public-tenant-course.request.ts` | T2 | Raw duplicate-aware query/path validation and normalization |
| `services/tenant-service/dto/response/public-tenant-course.response.ts` | T2 | Explicit runtime-validated DTO projections, ISO timestamps |
| `services/tenant-service/exceptions/public-tenant-course.exception.ts` | T2 | Safe public exception and field errors |
| `services/tenant-service/helpers/public-tenant-course.helper.ts` | T2/T5 | Request deadline, cancellation and explicit error mapping |
| `services/tenant-service/middlewares/public-tenant-course.middleware.ts` | T2 | Local CORS/no-store/referrer headers and shared safe errors |
| `services/tenant-service/routes/public-tenant-course.route.ts` | T2/T3 | Exact shape matching, method/preflight boundary, legacy fallthrough |
| `services/tenant-service/controllers/public-tenant-course.controller.ts` | T3/T5 | HTTP adapter, body rejection, disconnect/budget cleanup |
| `services/tenant-service/repositories/public-tenant-course.repository.ts` | T3/T4/T5 | Tenant-only active scope/ACL joins, count/page snapshots and finite driver operations |
| `services/tenant-service/services/public-tenant-course.service.ts` | T3/T4/T5 | Four use cases, final Auth binding check and fresh result projection |
| `services/tenant-service/index.ts` | T3 | Mount isolated router ahead of legacy middleware |
| `services/tenant-service/test/public-tenant-course.test.ts` | T2/T5 | Strict input, DTO/privacy, error and router checks |
| `services/tenant-service/test/public-tenant-course.integration.test.ts` | T3/T4/T5 | Real Mongo ACL parity, deterministic scope races, timeout and query evidence; Auth double labelled |
| `test/tenant-course.integration.ts` | T6 | Spawned real Auth/Tenant/Mongo session/HTTP, fault and concurrent revocation evidence |
| `package.json` | T7 | Sequential new suite and root npm test discovery |
| `.github/workflows/auth-features.yml` | T7 | Exact new-file allowlist and accurate Node suite summary |
| `services/tenant-service/README.md` | T8 | Direct API contract/runtime/errors/verification and remaining gateway gate |
| `docs/engineering/frontend-api-map.md` | T8 | Minimal read contract handoff; gateway/FE integration still pending |
| `docs/plans/2026-12-11/public-tenant-course-pr-2a.md` | T0/T8 | Approval record and Cook completion status; Test/Review sign-off reserved |
| `docs/handoffs/2026-12-11-public-tenant-course-contract.md` | T0/T8 | Stage history, approved scope, actual checks and next handoff |
| This Cook report | T8 | Commands/results, task/acceptance evidence and practical limits |
| Existing task Scout/Brainstorm reports | T1 checkpoint | Preserve the approved inputs in the branch; no rewritten findings |

## Tasks and checkpoint commits

T0 verified the fresh remote/base, existing worktrees and user work before
`npm ci --no-audit --no-fund`. Install succeeded (213 packages), lockfile unchanged.
Baseline Node build/typecheck and 13 gateway/operations static tests passed.

| Task | Local checkpoint | Result |
| --- | --- | --- |
| T1 contract/examples/ADR | `aeca8ac` | DONE; two contract/example tests passed at this checkpoint |
| T2 validation/DTO/HTTP boundary | `281dad0` | DONE; Tenant build and four boundary tests passed |
| T3 tenant reads/mount | `6d770bc` | DONE; Tenant build and initial two Mongo tests passed |
| T4 course reads/policy | `77cb29e` | DONE; four Mongo tests and five existing internal tests passed |
| T5 final scope/deadline | `b4252b5` | DONE; final nine Mongo tests include race, real timeout and explain |
| T6 real sessions/HTTP | `509dc73`, `531c003` | DONE; final twelve real HTTP tests passed |
| T7 npm/CI discovery | `071ce3d` | DONE; root regression and actual CI scope checks passed |
| T8 documentation/handoff | Documentation checkpoint containing this report | DONE; scoped diff/link/cleanup checks |

No approved implementation tasks remain. Formal Test/Review and PR 2B are
separate requested stages, not implementation deferrals.

## Verification and actual results

Commands were executed sequentially for builds and integration suites. The final
root test run was repeated after adding the last two real-session authorization
cases; it includes all final code/test changes. Documentation-only edits followed.

| Command/check | Actual result |
| --- | --- |
| `npm ci --no-audit --no-fund` | PASS; no dependency/lockfile delta |
| `npm run build` | PASS at preflight; final root npm test also built all Node workspaces sequentially |
| `npm run build --workspace @saas/tenant-service` | PASS at implementation checkpoints |
| `npm run typecheck --workspace @saas/tenant-service` | PASS after final service/deadline changes |
| `npm run typecheck` | PASS across all Node workspaces; subsequent changes were root test fixtures/docs only |
| `node --test test/tenant-course-contract.test.js test/gateway-auth-config.test.js test/operations-config.test.js` | PASS 17/17, fail/skip 0 |
| `node --import tsx --test --test-concurrency=1 test/tenant-course.integration.ts` | Initial FAIL at fixture login 400; fixed test email domain, focused run then PASS 10/10; final 12/12 inside npm test |
| `npm test` | Final PASS **123/123**, fail/skip/cancelled 0; includes new sequential public suite |
| `node --import tsx --test --test-concurrency=1 services/tenant-service/test/internal.integration.test.ts` | PASS 5/5, fail/skip 0 |
| `node --import tsx --test --test-concurrency=1 --test-name-pattern='reporting policy\|personal library context\|dashboard composes\|management reference' test/operations.integration.ts` | PASS four targeted Node operations tests; cross-language native test excluded, not a full operations run |
| Workflow YAML parse, extracted Bash `-n`, real case/default with positive/negative path fixtures | PASS; unrelated Tenant model/route/new-suffix paths still rejected |
| Unmodified workflow scope script against actual `origin/main...HEAD` diff | PASS exit 0 |
| `git diff --check`, scoped diff/status, task-owned cleanup | PASS; no remaining public fixture directories or Auth/Tenant fixture PIDs |
| `git ls-remote origin refs/heads/main` | Remote still `a5002d2`, matching the task base |

Final root test breakdown: root static 28, common 4, HTTP 1, platform 15, Auth
features/security 41, actor delegation 9, public boundary 4, public Mongo 9,
public real HTTP 12 = 123. `npm run test:tenant-course` invokes the last three
suites in that exact order; CI calls it via npm test. Existing explicit bash/tee
fail-fast tests still pass.

Local ignored logs: `.test-data/pr2a-node-tests.log`,
`.test-data/pr2a-typecheck.log`. No response bodies/session secrets are added to
reports. Service fixture log assertion checks password, generated credentials and
session cookies are absent from captured service output.

Query fixture evidence: 304 courses, page limit 2, two aggregate calls per
snapshot (tenant context + course rows/count), 304 documents examined by the
course cursor. Captured snapshot readConcern and maxTimeMS were checked. The
temporary query-evidence JSON was removed with its owned DB directory; the
sanitized summary remains in the Node log. This is bounded-query evidence, not a
production latency or index sufficiency claim.

## Acceptance evidence for the Test handoff

This table maps Cook checks to the approved criteria. Formal Test/Review decisions
are deliberately not marked completed in the Plan.

| Criteria | Cook evidence |
| --- | --- |
| AC1–AC2 contract/DTO | Contract refs/examples, closed field sets, real HTTP conformance, timestamp/ID/corrupt-row unit cases |
| AC3 tenant visibility | Real sessions with multiple membership roles; empty actor; inactive/suspended/deleted tenant and inactive/revoked/deleted/unknown-role membership rows/counts |
| AC4 course policy | Differential against existing CourseService.canAccessCourse, role/status matrix, hidden/deleted/cross-tenant details, platform no bypass |
| AC5 spoofing/revocation | Query/header/GET JSON+chunked body rejection; real logout in flight; fresh member/enrollment/role/assignment/course/tenant checks and next-request denial |
| AC6 query/count/order | Duplicate/operator/unknown/bounds/ID tests; literal escaped search; role/status intersection, tie-break, beyond-last page and fresh count |
| AC7 safe failures | Real Auth credential/protocol/404/409/disconnect/slow-body proxy failures, real Mongo error and recovery, safe unexpected 500 unit case |
| AC8 HTTP/regression | HEAD/OPTIONS/405/no-store/CORS, zero OPTIONS data calls, dashboard/legacy fallthrough, platform/Auth/internal/operations regressions |
| AC9 bounded reads/cleanup | Transaction snapshot, maxTimeMS/abort budget, delayed real Mongo aggregate, subsequent read recovery, 304-row explain, owned fixture cleanup |
| AC10 npm/CI | Root 123 tests include 25 new public runtime cases plus contract/CI checks; sequential script, exact scope acceptance/rejection, bash/tee tests |
| AC11 Git/scope | Fresh base verified, local checkpoint commits, preserved other worktrees, no publication or lockfile/dependency/schema delta |
| AC12 handoff | ADR/README/api-map/Plan/handoff distinguish direct readiness from gateway/FE pending |

## Corrections, limits and next stage

The real fixture initially used a `.test` email domain rejected by existing Auth
validation. Only fixture data changed to `@example.com`; production validation
was not relaxed. Two extra T6 acceptance cases were committed after the first
green T7 run to cover all planned real-session scope changes and invalid records.
No material design deviation, production test hooks or new dependency was needed.
Dependency injection in the service is an ordinary adapter boundary; successful
session enforcement is proven with real Auth, not an identity double.

The 150ms Mongo budget / 1000ms server-block failpoint returned dependency failure
and settled in about 1.01s, below the test's 2.5s bound. Cleanup/protocol latency
can exceed an operation budget; this test does not prove a hard wall of 150ms or
a production 8s end-to-end SLA. No detached Promise.race leaves a query behind.

Full Java/Python operations, FE, Docker/Kong HTTPS and remote CI were not run in
Cook 2A. Prior PR #37 CI failures remain historical, not reclassified as passing
or still failing here. No gateway/OPA/FE source was changed or live feature flag
enabled. No performance guarantee or automatic cross-service revocation is
claimed. Test should assess the supplied direct-service evidence, then Review;
PR 2B needs its own approved gateway plan and real HTTPS Auth/Tenant/Kong fixture.
