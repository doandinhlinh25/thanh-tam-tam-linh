# Cook follow-up: PR 2A Review R1/R2

- Date: 2026-12-11. Owner: Codex, one owner, sequential builds/tests.
- Status: **DONE — R1/R2 implemented and implementation checks passed**.
  Formal Test/Review reassessment remains the next stage.
- Authorization: user “$cook sửa 2 lỗi đi”, approved
  [Plan](../../plans/2026-12-11/public-tenant-course-pr-2a.md), and
  [Review findings](2026-12-11-public-tenant-course-contract-review.md).
- Worktree/branch: `thanh-tam-tam-linh-tenant-course`,
  `feat/public-tenant-course-contract`. Initial clean HEAD `bb601b2`.
- GitHub main fetched and independently checked before edits: still
  `a5002d234f6655d39a2832fe1c40eac4e713825f`, the approved base and ancestor of HEAD.
  Existing main/other worktrees were preserved. No dependencies were installed
  or changed, no publication or history rewrite performed.

## Implementation and checkpoints

**R1 — `8286740`**, `fix(tenant): preserve public read status for cache validators`:
the exact public GET/HEAD boundary discards If-None-Match and If-Modified-Since
before Express computes response freshness. Verified GET returns 200 with the
shared envelope; HEAD keeps its verified status and has no body. The response
retains no-store. Auth/session/scope checks and legacy/global Express configuration
are unchanged. OpenAPI/runtime documentation now explicitly state this behavior.

Regression uses node:http so the client does not insert fetch's no-cache header
and accidentally conceal the original defect. Real Auth/Tenant/Mongo checks cover
matching/nonmatching/wildcard ETags on all four operations, both Auth calls for
successful GET/HEAD, anonymous 401 and scoped-denied 404. The boundary test also
covers date validators while verifying a legacy route still returns conditional
304, establishing that the fix is local.

**R2 — `61be2ec`**, `fix(tenant): encode literal NUL in course search patterns`:
after escaping ordinary regex metacharacters, the public course query encodes
NUL as a regex hex escape. BSON can serialize the pattern and Mongo still matches
NUL literally. The existing search contract is preserved: no new validation
restriction, trimming change, dependency-error remapping or legacy helper edit.

Real Auth/Tenant/Mongo regression inserts task-owned courses with NUL in name/code
and a distinct literal backslash-x00 name. It verifies NUL alone, embedded NUL,
literal backslash, regex metacharacters, empty matches, status intersection and
current membership/course access. Fixture rows are removed in finally; subsequent
ordinary reads retain the original count.

| File changed | Plan task / finding | Reason |
| --- | --- | --- |
| `services/tenant-service/middlewares/public-tenant-course.middleware.ts` | T2/T5, R1 | Keep uncached public GET/HEAD status/envelope when validators are present |
| `services/tenant-service/test/public-tenant-course.test.ts` | T2/T6, R1 | Date-validator regression and preservation of legacy conditional behavior |
| `test/tenant-course.integration.ts` | T6, R1/R2 | Raw conditional HTTP plus real Auth/Tenant/Mongo NUL-search regressions |
| `contracts/openapi/tenant-course.v1.yaml` | T1/T8, R1 | Document cache-validator handling without adding 304 to the contract |
| `services/tenant-service/README.md` | T8, R1 | Runtime handoff for verified 200 behavior |
| `services/tenant-service/repositories/public-tenant-course.repository.ts` | T4, R2 | Encode NUL locally while retaining literal search and ACL/filter predicates |
| Plan and task handoff | T8 | Record implementation/verification status and remaining stage gates |
| This report | T8 | Preserve actual failures, corrections, passing checks and limits |

No material plan deviation. Reusing one safe RegExp for name/code is local to R2.
No Auth/policy/schema/index/dependency, gateway/OPA or FE changes were needed.

## Commands and actual results

Commands ran in the task worktree. Build/test pipelines used `set -e -o pipefail`;
the deliberately failing before-fix runs used pipefail so tee preserved failure.
Ignored evidence is in `.test-data/pr2a-review-fixes/`.

| Command/check | Exit | Actual outcome |
| --- | --- | --- |
| `git status --short --branch`; worktree/log/diff/cached preflight | 0 | Clean initial `bb601b2`, existing worktrees preserved |
| `git fetch origin main`; `git ls-remote origin refs/heads/main`; ancestry check | 0 | Main/base still `a5002d2`, no integration/history rewrite needed |
| `node --import tsx --test --test-concurrency=1 --test-name-pattern='conditional validators' test/tenant-course.integration.ts` before R1 fix | 1 | **FAIL reproduced**: actual 304, expected 200; `r1-before.log` |
| `npm run build --workspace @saas/tenant-service` first R1 attempt | 2 | **FAIL** from the new test fixture's inferred header-object union; corrected to an explicitly typed Record array; `r1-build.log` |
| Same Tenant build after fixture correction | 0 | PASS; `r1-build-after.log` |
| `node --import tsx --test --test-concurrency=1 services/tenant-service/test/public-tenant-course.test.ts` | 0 | PASS 7/7; `r1-unit.log` |
| Same focused conditional test after R1 fix | 0 | PASS 1/1, complete four-operation validator/auth/denial matrix; `r1-after.log` |
| `node --test test/tenant-course-contract.test.js` | 0 | PASS 4/4; `r1-contract.log` |
| `node --import tsx --test --test-concurrency=1 --test-name-pattern='literal course search' test/tenant-course.integration.ts` before R2 fix | 1 | **FAIL reproduced**: actual 503, expected 200; `r2-before.log` |
| `npm run build --workspace @saas/tenant-service` after R2 | 0 | PASS; `r2-build.log` |
| Same focused literal-search test after R2 fix | 0 | PASS 1/1 with real Mongo literal matching and ACL/filter cases; `r2-after.log` |
| `npm test` at `61be2ec` | 0 | **PASS 129/129**, fail/skip/cancelled 0, builds and integration suites sequential; `node-tests-final.log` |
| `npm run typecheck` | 0 | PASS all Node workspaces; `typecheck-final.log` |
| `node --import tsx --test --test-concurrency=1 services/tenant-service/test/internal.integration.test.ts` | 0 | PASS 5/5; `tenant-internal.log` |
| `node --import tsx --test --test-concurrency=1 --test-name-pattern='reporting policy\|personal library context\|dashboard composes\|management reference' test/operations.integration.ts` | 0 | PASS four targeted Node tests, not a full cross-language operations run; `operations-node.log` |
| Unmodified CI scope script against actual branch diff | 0 | PASS; exact scope/default rejection retained |
| Scoped diff / whitespace / fixture cleanup | 0 | Only planned R1/R2/runtime/test/docs changes; no generated fixtures, owned service processes or out-of-scope deltas |

Final root test breakdown: root static 28 + common 4 + HTTP 1 + platform 15 + Auth
features/security 41 + actor delegation 9 + public unit 7 + public Mongo 9 + public
real HTTP 15 = **129**. The public runtime suite totals 31; it is included in the
root count. Three new tests account for the increase from the previous 126.

The before-fix failures are now passing regressions, not outstanding failures.
The temporary TypeScript fixture failure was corrected before R1 commit. No
expectation, production safeguard or original test was weakened to obtain PASS.

## Handoff and remaining work

R1 and R2 are implemented within T2/T4/T6/T8. Cook evidence addresses the affected
AC1/AC2/AC6/AC7/AC8; the historical Test and Review reports remain unchanged.
Formal `$test` and `$review` must reassess the fixed HEAD. Do not interpret this
Cook checkpoint as replacing the previous Review decision with an approval.

Review S1 is a Low test-strengthening suggestion, not one of the two requested
defects, and is unchanged. Deadline/cleanup, production performance and
cross-service atomicity limits remain as documented. No Kong HTTPS/browser/FE,
full Java/Python operations or remote Node22 CI run was added here. Those checks
are not claimed as passing. PR 2B/gateway publication remains separate.

No implementation task for the requested two fixes remains. Local commits follow
the standing instruction to commit small completed changes; nothing was pushed,
merged, deployed or published. Recommended next stage: `$test`, then `$review`.
