# Test follow-up: PR 2A Review R1/R2 fixes

- Date: 2026-12-11. Stage: Test, user requested `$test` after the R1/R2 Cook fixes.
- Overall status: **PASS within the approved PR 2A direct-service scope**.
- Tested HEAD: `d2f1c58c08a538bd64afa35036ee5459ad890440`, branch
  `feat/public-tenant-course-contract`, isolated `-tenant-course` worktree.
- Relevant fixes: `8286740` (R1 conditional responses), `61be2ec` (R2 literal NUL
  search); `d2f1c58` only records Cook evidence. Full base:
  `a5002d234f6655d39a2832fe1c40eac4e713825f`. Remote GitHub main was checked again
  by ls-remote and still matches this ancestor.
- Inputs: approved [Plan](../../plans/2026-12-11/public-tenant-course-pr-2a.md),
  [Review findings](2026-12-11-public-tenant-course-contract-review.md),
  [Cook follow-up](2026-12-11-public-tenant-course-contract-review-fixes-cook.md),
  actual branch/fix/working/staged diff and untracked inventory.

## Scope and environment

Linux; Node v24.14.0, npm 11.9.0, existing lockfile-installed dependencies and native
MongoDB 7.0.24 replica-set fixtures. Build, typecheck and integration suites ran
sequentially. Real HTTP tests start Auth before Tenant, with isolated fixture
databases and owned temporary paths. No dependency installation, production data
access, deployment or changes to other worktrees were needed.

Initial status was clean at `d2f1c58`. The actual fix diff changes only the public
header boundary, public course regex construction, corresponding tests, contract
description and runtime/task docs. Gateway/OPA/FE/Auth source, lockfile, Tenant
models/indexes/migrations have no delta. Authentication, final snapshot logic and
legacy search helper are unchanged. No implementation or test file was edited in
this Test stage; subsequent changes are this report, the handoff and Plan status.

## Commands run and actual results

Logs are local ignored files under `.test-data/pr2a-review-fixes-test/`. The main
command sequence used `set -e -o pipefail` and `2>&1 | tee <log>`; each command
completed before the next began. No failing test was hidden by tee.

| Command/check | Exit | Actual result |
| --- | --- | --- |
| `npm test` | 0 | **129/129 PASS**, fail/skip/cancelled 0; `node-tests.log` |
| `npm run build` inside npm test | 0 | All Node workspaces built sequentially: common, HTTP, Auth, Billing, Identity, Notification, Tenant |
| `npm run typecheck` | 0 | All Node workspaces PASS; `typecheck.log` |
| `node --import tsx --test --test-concurrency=1 services/tenant-service/test/internal.integration.test.ts` | 0 | **5/5 PASS**, fail/skip 0; `tenant-internal.log` |
| `node --import tsx --test --test-concurrency=1 --test-name-pattern='reporting policy\|personal library context\|dashboard composes\|management reference' test/operations.integration.ts` | 0 | **4/4 targeted Node tests PASS**, fail/skip 0; `operations-node.log`; not a full cross-language operations run |
| `git diff --check a5002d2...HEAD`; working/staged diff inventory | 0 | No whitespace issues, unrelated changes or generated fixture files |
| `git merge-base --is-ancestor a5002d2 HEAD`; `git ls-remote origin refs/heads/main` | 0 | Correct ancestry; live remote remains `a5002d2` |
| Workflow YAML parse, extracted scope Bash `-n`, unmodified scope script on actual branch diff | 0 | Scope passes, plus root static tests verify positive/negative allowlist and tee failure propagation |
| Manifest lint discovery / protected-path diff | 0 | Node manifests have no lint script; no out-of-scope source/schema/dependency delta |
| Documentation local-link check | 0 | 29 task/runtime links checked before this report; none missing |
| Fixture directory/PID inventory after all suites | 0 | No public fixture directories or Auth/Tenant fixture PIDs remain |

Root test totals: static 28 + common 4 + HTTP 1 + platform 15 + Auth 41 + actor
delegation 9 + public unit 7 + public Mongo 9 + public real HTTP 15 = **129**.
`npm run test:tenant-course` ran inside npm test and accounts for the final three
suites, **31 public runtime cases**. It was not repeated as a separate full run.
Overlapping suite counts are not added to the root total.

## R1/R2 reassessment

| Finding | Test result | Evidence from this run |
| --- | --- | --- |
| R1 — conditional success turns into undocumented 304 | PASS | `conditional validators preserve authenticated envelopes and HEAD status on all four reads` passes through real Auth/Tenant/Mongo using raw node:http. Matching, nonmatching and wildcard ETags retain GET 200/schema/data and HEAD 200/empty body. Both Auth checks, anonymous 401, scoped 404 and no-store remain enforced |
| R1 — date validators and legacy scope | PASS | `public reads ignore date validators while legacy responses retain conditional semantics` verifies public 200/envelope and legacy 304 for If-Modified-Since/wildcard validators; no global Express behavior changed |
| R2 — NUL becomes false datastore outage | PASS | `literal course search handles NUL alone, embedded text and escaped metacharacters on real Mongo` verifies actual matches on NUL in name/code, literal backslash-x00 distinction, escaped metacharacters, nonmatches, status intersection, student visibility, anonymous 401 and outsider 404; ordinary reads recover their original count |

The regression assertions check status, schema, returned IDs/counts, auth calls
and denied access; they would detect the previously observed 304/503 behavior.
The code inspection confirms R1 is confined to matched public GET/HEAD requests;
R2 escapes regex metacharacters before encoding NUL and preserves literal input.
No input restriction, authorization relaxation or dependency-error swallowing was
introduced to pass these tests.

## Acceptance mapping

| Criterion | Status | Evidence |
| --- | --- | --- |
| AC1 — contract/operations | PASS | Four exact GET/HEAD/OPTIONS paths and 405 matrix; contract refs/examples; conditional 200 behavior now documented and tested |
| AC2 — envelope/minimal DTO | PASS | Closed field/privacy/corrupt metadata tests and real HTTP schemas; conditional GET retains the envelope, HEAD has no body |
| AC3 — active tenant/membership | PASS | Real sessions cover per-tenant roles, empty account, inactive/suspended/deleted tenants and inactive/revoked/deleted/unknown-role memberships, including totals |
| AC4 — course policy/isolation | PASS | Mongo differential against CourseService, real role/status matrix, assignment/enrollment filters, cross-tenant/deleted/hidden course denial, no platform bypass |
| AC5 — spoofing/final verification | PASS | Header/query/GET-body rejection, final session/CSRF binding, real session revoke and scope mutations in flight; conditional requests still authenticate twice |
| AC6 — query/search/pagination | PASS | Strict duplicate/operator/unknown/ID/page bounds, literal regex and NUL matching, status intersection, stable ties, filtered count and beyond-last empty page |
| AC7 — distinct safe errors | PASS | Session 401 vs safe scope 404 and Auth/Mongo 503; malformed/credential/disconnect/body timeout cases; final snapshot failure does not return stale data; NUL no longer causes false 503 |
| AC8 — HTTP/regressions | PASS | Conditional GET/HEAD/date cases, no-store, CORS/preflight/405/body validation and zero preflight dependency reads; legacy/internal/dashboard regressions |
| AC9 — bounded reads/cleanup | PASS within documented limits | Snapshot/maxTimeMS capture, delayed real Mongo query fails safely and subsequent read works; 304-course explain returns two rows/two aggregate calls, 304 docs examined; fixture cleanup confirmed |
| AC10 — npm/CI/sequential checks | PASS | Root npm test actually runs all 31 public cases; exact CI allowlist/default rejection/tee checks and typecheck pass; service builds/tests sequential |
| AC11 — Git/scope/preserved work | PASS | Clean initial status, main/base ancestry, scoped fix commits, no unrelated changes, publication or operations on the original dirty main |
| AC12 — truthful handoff | PASS | Plan/runtime/contract/Cook reports retain direct-service vs gateway/FE distinction; this Test adds current evidence without replacing the prior Review decision |

## Failures and regression analysis

No required check failed in this Test run, so there is no newly failing command
requiring an isolated base-worktree comparison. No baseline worktree, stash or
test-expectation change was needed. Expected negative HTTP statuses are passing
assertions, not suppressed failures. Cook's historical red tests and fixture
typing failure remain recorded in its report; they were not reclassified here.

R1/R2 now pass their specific regressions and existing platform/Auth/delegation,
Tenant internal and targeted operations checks. This is Test verification of the
fixed HEAD, not a new Review approval or a guarantee that no other defect exists.

## Gaps and environment limits

- Review S1 remains an optional Low suggestion: the checked-in 1s-block Mongo
  test allows 2.5s settlement and is weak evidence of abort timing. This run took
  about 1.01s. It confirms safe failure/recovery, not a hard 150ms deadline, an
  8s production SLA or the stronger timing guarantee S1 proposes. No test was
  weakened or broadened during this Test-only request.
- The 304-course explain is bounded fixture evidence, not a load test or proof
  of production index/latency sufficiency. Auth/Tenant checks are not atomic
  across services; pagination is not a snapshot across requests.
- OPA CLI is unavailable (`command -v opa` produced no path); policy tests were
  not run. Gateway/OPA code is unchanged and existing static checks passed.
- Node manifests provide no lint script; no lint check was invented. Local Node
  is 24.14.0, while remote CI config uses Node 22. Remote CI has not run for this
  unpublished branch; local PASS does not imply remote CI is green.
- FE, Docker/Kong HTTPS, full Java/Python operations and production load/deploy
  were not run. They are outside the approved focused 2A checks. PR 2B must prove
  real HTTPS gateway/browser behavior before FE activation.

All required checks in scope passed. Next stage: `$review` of the fixed HEAD.
Nothing was pushed, merged, deployed or published by this verification.
