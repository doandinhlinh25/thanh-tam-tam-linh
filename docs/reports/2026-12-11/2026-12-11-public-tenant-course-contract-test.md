# Test: PR 2A — public Tenant/course reads

- Date: 2026-12-11. Stage: Test, requested by user `$test`.
- Overall status: **PASS for the approved PR 2A direct-service scope**.
- Branch/worktree: `feat/public-tenant-course-contract`, isolated
  `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-tenant-course`.
- Production implementation tested: Cook commit `ee74568ad2b2eebfa605e8c472c6d30f6bd0d714`.
  Final test commit: `a2881fbe6c36f99f17138565fd507da63d580b88` (three additional
  acceptance tests, no production changes). Final root regression ran at this
  commit. Only this report, Plan checkboxes and handoff were edited afterwards.
- Base: `a5002d234f6655d39a2832fe1c40eac4e713825f`; live GitHub main checked by
  `git ls-remote origin refs/heads/main` still matches. Base is an ancestor of HEAD.
- Inputs: approved [Plan](../../plans/2026-12-11/public-tenant-course-pr-2a.md),
  [Cook evidence](2026-12-11-public-tenant-course-contract-cook.md),
  [handoff](../../handoffs/2026-12-11-public-tenant-course-contract.md) and actual
  `a5002d2...HEAD` diff, working/staged diff and untracked inventory.

## Environment and scope

Linux, Node v24.14.0, npm 11.9.0; lockfile-installed dependencies already present.
Native MongoDB 7.0.24 replica-set fixtures use separate temporary paths/databases.
Builds, typechecks and service integration suites ran sequentially. Real Auth
starts before Tenant in the HTTP fixture. No real data, credentials, existing
service stack or other worktree was changed.

The initial worktree was clean at `ee74568`, nine commits over main. The actual
diff includes OpenAPI/examples, the isolated public HTTP/read boundary, explicit
DTO/validation/error/deadline code, Tenant-only repository/service, tests, npm/CI
wiring and task/runtime docs. Gateway/OPA/FE/Auth source, package-lock, Tenant
models, indexes and migrations have no delta. Read the real handlers/tests and
CI case/default logic rather than treating the Cook report as proof.

## Commands and results

The initial root run at `ee74568` passed 123/123. After adding the three scoped
tests below, the public suite and Tenant typecheck passed, then root npm test was
run again at `a2881fb`. Counts below use the final run; overlapping suite counts
must not be added together.

All logged commands used `set -e -o pipefail` and `2>&1 | tee <log>` so a failing
command cannot be hidden by tee. Logs are local ignored files under
`.test-data/pr2a-test-stage/`.

| Check / exact command | Exit | Result / evidence |
| --- | --- | --- |
| `npm test` | 0 | **126/126 PASS**, fail/skip/cancelled 0; `node-tests-final.log` |
| Build inside `npm test`: `npm run build` → `npm run build --workspaces --if-present` | 0 | Common → HTTP → Auth → Billing → Identity → Notification → Tenant, sequential |
| `npm run typecheck` | 0 | All Node workspaces PASS; `typecheck.log` |
| `npm run test:tenant-course` | 0 | **28/28 PASS**: boundary 6, Mongo 9, real Auth/Tenant HTTP 13; `public-reads.log`; also included in final npm test |
| `npm run typecheck --workspace @saas/tenant-service` | 0 | PASS after new tests; `tenant-typecheck-final.log` |
| `node --import tsx --test --test-concurrency=1 services/tenant-service/test/internal.integration.test.ts` | 0 | 5/5 PASS; `tenant-internal.log` |
| `node --import tsx --test --test-concurrency=1 --test-name-pattern='reporting policy\|personal library context\|dashboard composes\|management reference' test/operations.integration.ts` | 0 | Four targeted Node operations tests PASS; `operations-node.log`; not full cross-language operations |
| `git diff --check a5002d2...HEAD`; working/staged diff checks | 0 | No whitespace errors, unrelated edits or generated fixture files |
| `git merge-base --is-ancestor a5002d2 HEAD` | 0 | Implementation branch based on the verified main commit |
| `git ls-remote origin refs/heads/main` | 0 | Remote remains `a5002d2`, same as base |
| Workflow YAML parse, extracted Bash `-n`, positive/negative scope fixtures | 0 | Included in root contract tests; unknown Tenant model/route/suffix paths remain rejected |
| Unmodified workflow scope script executed on actual `origin/main...HEAD` | 0 | All committed PR files accepted; default rejection preserved |
| Local documentation link check | 0 | 24 existing runtime/ADR/handoff links checked, none missing |
| Task-owned fixture/process inventory after suites | 0 | No remaining `tenant-course-real-*` / `public-tenant-db-*` directories or Auth/Tenant fixture PIDs |

Final npm test breakdown: root static 28 + common 4 + HTTP 1 + platform 15 + Auth
features/security 41 + actor delegation 9 + public boundary 6 + public Mongo 9 +
public real HTTP 13 = **126**. Root static checks include contract refs/examples,
explicit npm suite discovery, CI scope acceptance/rejection and bash/tee
failure propagation. No separate full build was repeated after the final npm test.

The workflow's actual scope check can be reproduced from the root without
replacing its file-list source:

```bash
node <<'NODE'
const {readFileSync} = require('node:fs');
const {spawnSync} = require('node:child_process');
const workflow = require('yaml').parse(readFileSync('.github/workflows/auth-features.yml', 'utf8'));
const script = workflow.jobs['auth-features'].steps.find(step => step.name === 'Enforce Auth and Actor dependency scope').run;
const result = spawnSync('bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', script], {encoding:'utf8'});
if (result.error) throw result.error;
process.stdout.write(result.stdout + result.stderr);
process.exit(result.status);
NODE
```

## Additional acceptance tests

Only two test files changed during this stage, committed separately as `a2881fb`:

- `services/tenant-service/test/public-tenant-course.test.ts`: changes to tokenId
  or CSRF binding during final Auth verification reject the result; failure of
  the final snapshot cannot fall back to initial empty success. These tests use
  labelled adapter doubles, not real-Auth E2E claims.
- `test/tenant-course.integration.ts`: all four paths have GET-equivalent HEAD
  headers and 400/401/404 errors without a body; POST/PUT/PATCH/DELETE return 405.
  OPTIONS still succeeds while Auth credential responses fail and a real Mongo
  aggregate failpoint is armed. Introspection count stays unchanged and the
  aggregate failure remains pending for the next GET, proving preflight reads
  neither Auth nor Tenant data. Allowed and denied origins are checked.

No production safeguards, expectations or tests were weakened. These cases
extend the approved AC5/AC7/AC8 boundary coverage.

## Acceptance criteria mapping

Test names refer to the checked-in public unit, Mongo and real HTTP suites.

| Criterion | Status | Evidence |
| --- | --- | --- |
| AC1 — four operations/contract | PASS | Root contract refs/examples and shape tests; real HTTP responses checked against closed schemas; all-four HEAD/OPTIONS/405 matrix |
| AC2 — explicit shared DTO/envelope | PASS | DTO field/privacy/corrupt-metadata unit case; real tenant/course list/detail conformance; lowercase IDs, UTC timestamps, no raw private fields |
| AC3 — active tenant/current membership | PASS | Real-session multitenant roles, empty account and inactive/suspended/deleted tenant + inactive/revoked/deleted/unknown-role membership cases verify rows and totals |
| AC4 — current course policy | PASS | Mongo differential against CourseService.canAccessCourse across valid roles/statuses; real HTTP role matrix, hidden/deleted/cross-tenant course denial and platform no bypass |
| AC5 — spoofing/revocation/fresh data | PASS | Query/header/GET JSON+chunked body rejection; real session logout and membership/enrollment/role/assignment/course/tenant in-flight changes; next-request deny; session/CSRF binding tests |
| AC6 — strict queries/pagination | PASS | Invalid/duplicate/operator/unknown keys and ID bounds; literal escaped search, status/rights intersection, stable tie-break, count-before-page, beyond-last empty and fresh count tests |
| AC7 — safe session/scope/dependency errors | PASS | Auth credential/protocol/404/409/disconnect/slow-body failures, Mongo command failure/recovery, final snapshot failure, missing/denied 404 equivalence and sanitized 500 unit case |
| AC8 — HTTP behavior/regressions | PASS | All-four HEAD success/errors, anonymous OPTIONS with dependencies failing, allowed/denied CORS, no-store/no Set-Cookie, body/method rejection; platform/Auth/internal/reporting/dashboard regression |
| AC9 — bounded reads/resource cleanup | PASS | Read-only Tenant aggregation/session code inspected; snapshot/maxTimeMS capture, real delayed Mongo aggregate and subsequent recovery; 304-course explain; clean fixture directory/PID inventory. Subject to deadline/performance limits below |
| AC10 — discovery/CI/sequential checks | PASS | Final root 126 tests execute the new suite, exact allowlist/default rejection and tee-fail-fast assertions pass; sequential builds/typecheck/integration commands |
| AC11 — main/commits/preserved work | PASS | Remote matches base, ancestry check succeeds, scoped checkpoint history, initial/final status inventory; no operations on original dirty main or publication |
| AC12 — truthful handoff/2B gate | PASS | ADR/README/api-map/Plan/Cook/Test distinguish direct-service evidence from gateway/FE pending; this report records Test evidence; Review remains a separate next stage |

## Failures and regression analysis

No required check failed in this Test stage; no failure reproduction or baseline
failure comparison was needed. Expected 400/401/404/405/503 responses are passing
negative test assertions, not hidden failures. An isolated baseline worktree was
not created because there was no failed check to classify.

The final production diff is unchanged from Cook. Existing platform 15, Auth 41,
actor-delegation 9, Tenant internal 5 and targeted Node operations 4 tests all
pass. Historical PR #37 Chat/Maven CI failures are outside the checks run here;
this report does not assume they disappeared or still reproduce.

## Coverage limits and checks not run

- **Kong HTTPS/browser/FE:** intentionally outside PR 2A, which does not change
  those sources or publish a gateway route. PR 2B must prove exact real HTTPS
  Auth/Tenant/Kong routing before FE live integration. Direct loopback HTTP is not
  browser cookie/TLS/gateway readiness evidence.
- **OPA:** CLI unavailable (`command -v opa` returned no path). `opa test
  infrastructure/gateway/opa/policies` was not run. Policy/plugin sources are
  unchanged; existing static fail-closed gateway tests passed.
- **Lint:** root and Node workspace manifests define no lint script; no lint
  command was invented. FE lint/tests do not cover this backend-only change.
- **Java/Python/full operations:** not required by the approved focused 2A plan;
  the native cross-language operations test was deliberately not selected. No
  Java/Chat build, Docker stack or production operation ran.
- **CI runtime:** local Node is 24.14.0; configured remote Node 22 CI has not run
  because this branch was not pushed. Local PASS is not remote CI approval.
- **Schema assertions:** the helper checks the vocabulary used by this contract
  and actual response/pagination semantics. It is not a standards-complete
  OpenAPI validator or a property/fuzz test suite.
- **Deadline/performance:** the 150ms-budget/1000ms-block Mongo test settled in
  about 1.02s, below its asserted 2.5s bound, with dependency failure and working
  subsequent reads. It does not prove a hard wall of 150ms including driver
  cleanup or an 8s production end-to-end SLA. Explain again showed 304 courses,
  two returned rows, two aggregate commands per snapshot, 304 docs examined.
  No load, latency SLA or production index sufficiency claim follows.
- **Revocation:** controlled races cover the final verification boundary, not
  atomic authorization across Auth/Tenant or revocation of bytes already sent.

All required checks within the approved PR 2A scope passed. Next stage:
`$review`; do not merge, publish gateway routes or activate FE from this result.
