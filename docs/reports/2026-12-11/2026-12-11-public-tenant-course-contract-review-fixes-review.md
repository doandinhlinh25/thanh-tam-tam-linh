# Review follow-up: PR 2A after R1/R2 fixes

- Date: 2026-12-11. Requested stage: `$review` after the second Test run.
- Decision: **APPROVE for the approved PR 2A direct-service scope**.
- Reviewed HEAD: `d5a376737fc9001b7446409466ebef0c7924b8ae`, branch
  `feat/public-tenant-course-contract`, isolated `-tenant-course` worktree.
- Base: `a5002d234f6655d39a2832fe1c40eac4e713825f`; live GitHub main rechecked,
  still the same ancestor. Initial working/staged/untracked inventory was clean.
- Inputs: original request, approved
  [Plan](../../plans/2026-12-11/public-tenant-course-pr-2a.md), prior
  [Review findings](2026-12-11-public-tenant-course-contract-review.md),
  [Cook fixes](2026-12-11-public-tenant-course-contract-review-fixes-cook.md),
  [current Test evidence](2026-12-11-public-tenant-course-contract-review-fixes-test.md),
  actual base/fix/working/staged diffs and test output.
- Reviewer: Codex, same owner as implementation/Test. This is a separate review
  pass with fresh critical checks, not an independent human or remote CI approval.

## Summary

R1 and R2 are resolved in the actual code, and their regression tests were rerun
during this Review. No unresolved confirmed defect, authorization bypass, unsafe
write or unmet PR 2A acceptance criterion was found. S1 remains a nonblocking Low
suggestion about timeout-test sensitivity; it is not a condition of approval.

The 32-file branch diff fits the approved contract/read-boundary/test/docs scope.
The implementation keeps Auth identity separate from Tenant membership/course
authorization, reads only Tenant-owned collections, and projects explicit DTOs.
Current session binding is checked before the fresh final snapshot, whose complete
rows/count are the only data returned. Strict path/query/body validation, shared
safe error categories, no-store/CORS, HEAD and anonymous preflight are isolated
from legacy/dashboard/internal routes.

Reviewed the complete public boundary, request/response DTOs, deadline/error
helpers, service/repository, legacy course policy used for comparison, contract,
CI discovery/scope logic, tests and handoff docs. No dependency/lockfile, model,
schema/index/migration, Auth source, gateway/OPA or FE delta was present. The fixes
do not expand scope or change authorization policy.

## Resolution of the previous confirmed defects

| Finding | Current status | Code and verification |
| --- | --- | --- |
| R1 — conditional GET/HEAD becomes an undocumented bodyless 304 | **Resolved** | `public-tenant-course.middleware.ts:13` removes If-None-Match and If-Modified-Since only for matched public GET/HEAD reads, so Express cannot convert their verified responses through freshness handling. Global ETag behavior and legacy routes are preserved. Contract/runtime docs explicitly describe the behavior |
| R2 — NUL literal search becomes false datastore unavailability | **Resolved** | `public-tenant-course.repository.ts:37` escapes regex metacharacters first, then encodes NUL as a hex escape. The same BSON-safe literal RegExp is used for name/code. No new input restriction, legacy helper change or blanket error swallowing was introduced |

R1's real Auth/Tenant/Mongo test uses node:http instead of a fetch client that
could insert no-cache and mask conditional behavior. It covers matching,
nonmatching and wildcard ETags on all four operations, GET envelopes, HEAD status,
both Auth checks, anonymous 401 and scoped 404. The unit test exercises date
validators and a legacy route that still returns 304. The change is confined to
the selected read boundary.

R2's real-Mongo test verifies NUL alone and embedded in names/codes, distinguishes
literal backslash-x00 from NUL, checks escaped regex metacharacters/nonmatches,
and preserves status/ACL intersection. Fixture rows are removed in finally, then
the ordinary read count is checked. It checks actual returned IDs/counts and
schemas, so changing a 503 into an incorrect empty success would still fail.

## Remaining findings, sorted by severity

### S1 — Tighten the delayed-Mongo regression test in a follow-up

- **Classification:** Suggestion; no current production timeout defect confirmed.
- **Severity:** Low, nonblocking.
- **Location:** `services/tenant-service/test/public-tenant-course.integration.test.ts:211`
  and `:213`.
- **Finding:** The 1000ms artificial block is shorter than the asserted 2500ms
  settle bound. Waiting for natural completion could satisfy this bound, which
  makes it a weak regression guard for effective cancellation.
- **Impact:** Future loss of abort timing might not be caught by this one case;
  its safe dependency-failure and subsequent-recovery checks remain useful.
- **Evidence:** The unchanged test and current Test log settle around 1.01s with
  a 150ms budget. The previous Review separately captured a 4000ms-block probe
  settling in 181ms with budget/command/abort timings. That supports the probed
  driver path, but is not a timing guarantee for all failures or a production SLA.
- **Recommendation:** In a future scoped test change, set the block longer than
  the accepted settle bound, record command timing, and keep safe failure,
  recovery and cleanup assertions. No implementation change or plan expansion is
  needed to accept PR 2A on this suggestion alone.

There are no other unresolved findings requiring a change before accepting this
PR's implementation. Historical R1/R2 findings remain in their original report
for traceability and are closed for the HEAD reviewed here.

## Acceptance criteria coverage

| Criterion | Review status | Basis in code and evidence |
| --- | --- | --- |
| AC1 — operations/contract | PASS | Four exact GET/HEAD/OPTIONS shapes, explicit 405, strict public schemas/examples and documented conditional 200 semantics; contract and HTTP regressions pass |
| AC2 — envelope/minimal DTO | PASS | Explicit metadata projections validate IDs/status/timestamps and omit private storage fields; safe shared envelope retained for conditional GET; HEAD remains bodyless |
| AC3 — active tenant/current membership | PASS | Active/nondeleted tenant match and actor-bound active/nondeleted membership/role lookup; multitenant/empty/inactive/deleted/unknown-role tests |
| AC4 — course policy/isolation | PASS | Tenant/course predicates and assignment/enrollment joins match valid-role CourseService read policy; real role matrix and differential tests deny hidden/cross-tenant scope and platform bypass |
| AC5 — spoofing/final verification | PASS | Cookie-derived Auth identity, no selector-header authority, body rejection, final actor/token/CSRF binding and fresh whole-query snapshot; session/scope races and conditional Auth-call assertions |
| AC6 — strict input/search/pagination | PASS | Duplicate/operator/unknown/bounds/ID validation, literal search including BSON-safe NUL, status intersection, filtered count/page, deterministic tie-break and beyond-last behavior |
| AC7 — safe distinct failures | PASS | Explicit session 401 vs scope 404 vs Auth/datastore 503, sanitized unexpected error; fault/recovery tests and no stale snapshot fallback; R2 no longer produces false 503 |
| AC8 — HTTP/legacy compatibility | PASS | CORS/no-store, independent OPTIONS, HEAD/method/body matrix, conditional/date behavior and unchanged legacy routing; internal/dashboard regression evidence |
| AC9 — bounded reads/cleanup | PASS within documented limits | Short Tenant-only read snapshots, session/query timeout and cursor/session cleanup, bounded result projection/facet/server-side joins; real timeout/recovery/explain evidence. S1 is optional test hardening, not an asserted SLA |
| AC10 — discovery/CI/sequential checks | PASS | npm test actually executes public unit/Mongo/real HTTP suites; exact allowlist/default rejection and tee propagation tests pass; build/typecheck/service suites run sequentially |
| AC11 — main/Git/scope | PASS | Base/remote main match, clean preflight, separate small fix commits and preserved worktrees; no source outside approved scope or publication |
| AC12 — truthful readiness/handoff | PASS | Contract/ADR/runtime/FE map distinguish direct-service completion from gateway/FE pending; Test and this Review record the current evidence/limits |

## Assessment of test evidence and checks run in Review

The latest Test run was at `d2f1c58`; `git diff d2f1c58...HEAD` contains only its
report, Plan note and handoff. Thus the tested implementation/tests are identical
to this Review's HEAD. Read the real test bodies and local logs rather than
assuming the report's PASS establishes all behavior.

Verified `.test-data/pr2a-review-fixes-test/node-tests.log`: suite totals are
28 + 4 + 1 + 15 + 41 + 9 + 7 + 9 + 15 = **129 pass**, zero fail/skip/cancelled.
The root typecheck log covers Tenant and the other Node workspaces; recorded
Tenant internal 5/5 and targeted Node operations 4/4 output also matches the
report. No build/test discovery or disabled-test workaround was found.

Fresh checks run during this Review, sequentially:

| Command/check | Actual result |
| --- | --- |
| `node --test test/tenant-course-contract.test.js` | Exit 0, **4/4 PASS**, fail/skip 0 |
| `node --import tsx --test --test-concurrency=1 services/tenant-service/test/public-tenant-course.test.ts` | Exit 0, **7/7 PASS**, fail/skip 0, including local conditional/date/legacy behavior |
| `node --import tsx --test --test-concurrency=1 --test-name-pattern='conditional validators\|literal course search' test/tenant-course.integration.ts` | Exit 0, **2/2 PASS**, fail/skip 0, real Auth/Tenant/Mongo R1/R2 regressions |
| Unmodified workflow scope script on actual branch diff | Exit 0; exact changed files accepted, default rejection remains in the script/tests |
| `git diff --check a5002d2...HEAD`, working/staged/untracked inventory and ancestry | Exit 0, clean initial status, correct base; no implementation edits during Review |
| `git ls-remote origin refs/heads/main` | Exit 0; live main remains `a5002d2` |
| Protected-path diff and owned-fixture cleanup inventory | No Auth/gateway/OPA/FE/model/schema/lockfile delta; zero public fixture directories or service fixture PIDs remaining |

The fresh checks did not modify test/implementation files, and fixtures only
created and cleaned their own temporary resources. Full root build/typecheck/
regression was not repeated in Review because source and tests are identical to
the verified Test HEAD; the relevant critical regressions were rerun instead.

## Remaining risks and decision boundary

This approval accepts the PR 2A implementation and closes R1/R2. It does not claim
production security certification or a guaranteed latency bound. Auth/Tenant
rechecks are not atomic across services; revocation cannot retract bytes already
sent. Offset pages do not share a snapshot. The 304-course fixture explains query
shape/cost, not production index sufficiency or load performance.

Local evidence uses Node 24.14.0; configured remote Node 22 CI has not run for the
unpublished branch. OPA CLI is unavailable and its policies are unchanged. No FE,
full Java/Python operations or Docker/Kong HTTPS check is added by this review.
Public gateway/browser verification and FE activation remain PR 2B/later work.
These are existing scope boundaries, not new conditions imposed on PR 2A.

**APPROVE.** No unresolved Critical/High/Medium confirmed finding or unmet PR 2A
acceptance criterion remains; S1 is an optional Low suggestion. This decision
supersedes the earlier REQUEST CHANGES only for the fixed implementation reviewed
here. Publication remains a separately authorized action and remote CI must be
assessed when a PR exists. Only this Review report and the handoff were written;
Plan/implementation/test files were preserved. No push, PR, merge or deployment.
