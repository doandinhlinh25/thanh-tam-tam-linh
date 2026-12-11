# Review: PR 2A — public Tenant/course reads

- Date: 2026-12-11. Requested stage: `$review`.
- Decision: **REQUEST CHANGES** — two confirmed Medium defects leave the public
  contract and input/error criteria unmet. No Critical or High defect confirmed.
- Reviewed HEAD: `980dd62b9608f326e1fc10edb368dc16350e4712` on
  `feat/public-tenant-course-contract`; base
  `a5002d234f6655d39a2832fe1c40eac4e713825f`.
- Worktree: `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-tenant-course`.
- Inputs: original request/standing instructions, approved
  [Plan](../../plans/2026-12-11/public-tenant-course-pr-2a.md),
  [Brainstorm](2026-12-11-public-tenant-course-contract-brainstorm.md), actual
  `a5002d2...HEAD` diff and
  [Test evidence](2026-12-11-public-tenant-course-contract-test.md).
- Reviewer: Codex, same owner as Cook/Test. This is an additional evidence-based
  pass using fresh probes, not separate human or remote CI approval.

## Summary and scope

The actual implementation follows the approved service boundaries: Auth supplies
verified identity/session binding, Tenant owns membership/course policy, and the
new repository only reads Tenant collections. Two Auth checks surround an initial
read, followed by a fresh whole-query Tenant snapshot. Only its final rows/count
are projected through explicit DTOs. Unsupported direct methods, anonymous
preflight and legacy fallthrough are isolated to exact operation shapes.

The 29-file diff contains the planned contract/examples, public boundary,
repository/service, npm/CI wiring, tests and task/runtime docs. No dependency,
lockfile, schema/index/migration, gateway/OPA/FE or Auth source delta was found.
The initial worktree/staged/untracked inventory was clean. Live GitHub main was
checked again and still matches `a5002d2`. No implementation file changed during
Review; allowed writes are this report and the appended handoff only.

Two additional inputs expose behavior outside the passing suite: Express silently
turns successful conditional reads into bodyless 304 responses; a NUL in accepted
literal search becomes a BSON serialization failure and is reported as datastore
unavailability. Neither finding demonstrates an authorization bypass, but both
need correction before accepting the advertised contract.

## Findings, sorted by severity

### R1 — Conditional reads bypass the documented success envelope

- **Classification:** Confirmed defect.
- **Severity:** Medium.
- **Location:** `services/tenant-service/controllers/public-tenant-course.controller.ts:21`;
  `services/tenant-service/middlewares/public-tenant-course.middleware.ts:10`.
- **Finding:** `res.json(success(data))` uses Express's default ETag/freshness
  handling. `Cache-Control: no-store` does not disable the subsequent `req.fresh`
  check. A successful GET or HEAD with `If-None-Match: *`, or a matching ETag,
  becomes 304. OpenAPI advertises no 304, and a successful GET no longer returns
  the required shared JSON envelope.
- **Impact:** A contract consumer can receive an empty, undocumented response
  even when it has no cached representation. Its normal status/JSON decoder
  cannot consume that success. This affects the shared public response path;
  `no-store` alone is not a fix. Session/ACL checks still run in the probe.
- **Evidence:** A read-only HTTP probe used the actual router, controller and
  service, with labelled Auth/snapshot adapter doubles. First GET returned
  `200`, 114 body bytes and `Cache-Control: no-store`. Matching-ETag GET, wildcard
  GET and wildcard HEAD each returned `304`, zero body bytes and `no-store`.
  There were eight Auth calls across the four requests, confirming both checks
  still ran. The relevant Express code is `response.js`'s
  `if (req.fresh) this.status(304)` before sending the body.
- **Recommendation:** Suppress implicit conditional-response conversion within
  the new public boundary so approved GET success remains 200/enveloped and HEAD
  keeps its documented status. Cover matching, nonmatching and wildcard
  If-None-Match on all four paths, including authentication/denial cases. Preserve
  legacy response behavior; do not change global Express settings as a shortcut.
  Disabling automatic ETag generation alone is insufficient for the wildcard
  case.

Minimal direct-service reproduction with an otherwise valid session:

```text
GET /api/v1/tenants
Cookie: <valid session cookie>
If-None-Match: *

Observed: 304, empty body, Cache-Control: no-store
Contract: successful GET returns 200 with TenantList envelope
```

### R2 — Accepted NUL search is misreported as a datastore outage

- **Classification:** Confirmed defect.
- **Severity:** Medium.
- **Location:** `services/tenant-service/dto/request/public-tenant-course.request.ts:35`;
  `services/tenant-service/repositories/public-tenant-course.repository.ts:40` and `:91`.
- **Finding:** `search=%00` is decoded to a one-character NUL string and accepted
  by Joi's trim/max validation. The reused escapeRegex only escapes regex
  metacharacters. Passing the resulting RegExp to Mongo BSON serialization throws
  `BSONError: value \u0000 must not contain null bytes`; the repository maps it to
  `503 DEPENDENCY_UNAVAILABLE`.
- **Impact:** Client-controlled search is classified as a datastore outage even
  when Auth/Tenant/Mongo are available. It violates the declared literal string
  search behavior and the distinction between bad input and dependency failure.
  A client may present or retry a false technical outage.
- **Evidence:** `parsePublicReadRequest('courseList', '/?search=%00', [validId])`
  accepted the input. A real BSON encoding probe then failed. An isolated native
  Mongo 7.0.24 HTTP probe used the production router/controller/service/repository,
  a labelled identity adapter double, active tenant/owner membership and one
  ordinary course. No search returned 200/total 1; `?search=%00` returned
  503/DEPENDENCY_UNAVAILABLE; subsequent `?search=Algebra` returned 200/total 1 and
  escaped `?search=%5B` returned 200/total 0. Mongo was healthy before and after.
- **Recommendation:** Make public literal search BSON-safe, for example by
  encoding NUL as an escaped regex literal, or explicitly reject it with safe
  400/VALIDATION_FAILED and document that restriction. Add real-Mongo regression
  tests for NUL alone and embedded in text. Keep the fix local to this public
  contract and preserve existing legacy behavior; do not hide encoding errors as
  dependency failures or weaken authorization.

Minimal direct-service reproduction as an active tenant member:

```text
GET /api/v1/tenants/<tenantId>/courses?search=%00
Cookie: <valid session cookie>

Observed: 503, error.errorCode=DEPENDENCY_UNAVAILABLE
Ordinary reads immediately before/after: 200
```

### S1 — Make the delayed-Mongo test distinguish cancellation from natural completion

- **Classification:** Suggestion, not a confirmed production deadline defect.
- **Severity:** Low.
- **Location:** `services/tenant-service/test/public-tenant-course.integration.test.ts:211` and `:213`.
- **Finding:** The failpoint blocks for 1000ms while the assertion permits 2500ms.
  Returning only when that block naturally ends can still satisfy the time bound;
  this is weaker than the test title's abort claim.
- **Impact:** A future loss of effective cancellation could remain unnoticed by
  this assertion. Existing safe dependency failure/recovery assertions remain
  useful and should be kept.
- **Evidence:** The checked-in test and Test log show about 1.02s for a 150ms
  budget. A separate Review probe with a 4000ms block rejected in 181ms: aggregate
  sent at 12ms, budget/command failure at 156ms, abortTransaction settled at 180ms.
  That probe supports effective cancellation for its scenario; it is not evidence
  of a current unbounded production operation or a production latency SLA.
- **Recommendation:** Block longer than the allowed settle time and assert
  dependency failure/settlement before natural completion, allowing measured
  cleanup slack. Capture command timing and verify the next read/session cleanup.
  This suggestion is not a prerequisite for resolving R1/R2.

## Requirements and acceptance coverage

Review statuses below are the current assessment. The previous Test PASS remains
an accurate record of the commands/cases that ran; it does not cover R1/R2.

| Criterion | Review status | Code/evidence assessment |
| --- | --- | --- |
| AC1 contract/operations | FAIL | Four exact reads, HEAD/OPTIONS and 405 exist; conditional 304 is undocumented (R1) |
| AC2 shared envelope/minimal DTO | FAIL | Projections validate/allowlist ID, status, metadata and timestamps; conditional GET omits the success envelope (R1) |
| AC3 active tenant/current membership | PASS | Tenant match + actor-bound active/nondeleted role lookup; real multitenant/empty/inactive/deleted membership tests |
| AC4 course policy/isolation | PASS | Tenant/course predicates and bounded assignment/enrollment joins match valid-role CourseService policy; differential/real role matrix; no platform bypass |
| AC5 spoofing/final recheck | PASS | Cookie-derived Auth identity; no selector-header fallback; body rejection; session binding check and fresh final full query; controlled revocation/race tests |
| AC6 strict query/pagination/search | FAIL | Duplicate/unknown/operator/ID/page/filter/count/tie-break behavior covered; NUL literal search fails encoding after validation (R2) |
| AC7 error categories | FAIL | Normal session/scope/Auth dependency mapping is safe; input encoding error is classified as datastore unavailable (R2) |
| AC8 HTTP/regression | FAIL | Normal CORS/preflight/body/method/HEAD behavior and legacy regressions covered; conditional HEAD adds an undocumented status (R1) |
| AC9 bounded reads/cleanup | PASS with stated limits | Read-only short snapshot transactions, finite Auth/Mongo budget, server-side joins/facet and finally cleanup; command-timed cancellation probe supports current driver behavior; S1 improves regression sensitivity |
| AC10 tests/CI | PASS | Scripts discover/run the new suites sequentially; exact allowlist and default rejection preserved; logs substantiate 126 tests. Input coverage gaps are R1/R2, not test-discovery defects |
| AC11 Git/scope | PASS | Main/base match, meaningful checkpoints, preserved worktrees and no publication; no out-of-scope implementation edits |
| AC12 truthful handoff | PASS | ADR/runtime/FE map distinguish direct service from gateway/FE; this Review records newly unmet criteria and keeps PR 2B separate |

## Test evidence and Review checks

- Read the test bodies and the ignored Test log
  `.test-data/pr2a-test-stage/node-tests-final.log`: its nine suite totals sum to
  126 pass, zero fail/skip. The head after `a2881fb` only adds Test documentation,
  so those runtime results correspond to the reviewed implementation.
- Re-ran `node --test test/tenant-course-contract.test.js`: exit 0, 4/4 pass.
- Re-ran `node --import tsx --test --test-concurrency=1 services/tenant-service/test/public-tenant-course.test.ts`:
  exit 0, 6/6 pass. Neither contains the conditional/NUL cases.
- Ran three isolated in-memory/loopback probes using `node --import tsx` with
  here-doc source, without creating or editing implementation/test files:
  conditional HTTP status/body, command-timed real Mongo timeout, real-Mongo HTTP
  NUL search. They exited 0 while confirming the observations above. A probe's
  successful exit is not a passing contract assertion for R1/R2.
- Inspected the installed Mongoose 8.24.7 / nested Mongo driver 6.20.0 timeout,
  cursor and transaction handling, rather than assuming the separate root driver
  6.21.0 is the one the repository uses.
- Ran `git diff --check a5002d2...HEAD`, status/diff inventories and live remote
  main check. Fixtures/servers/connections were closed and owned replica sets
  stopped in finally; no existing stack was stopped.
- No full root rebuild/regression was repeated during Review because no code was
  changed. No OPA, FE, Java/Python operations, Docker/Kong HTTPS or remote CI claim
  is added to the prior Test evidence.

## Remaining risks and next action

No current tenant-isolation bypass or write side effect was found in the reviewed
paths. This is not production security certification. Snapshot/identity checks
are not atomic across Auth/Tenant; offset pages are not a shared snapshot.
The 304-course explain is fixture evidence, not production index/latency proof.
Remote Node 22 CI, real HTTPS gateway/browser behavior and FE activation remain
separate from this local review. PR 2B must provide the gateway evidence.

**REQUEST CHANGES** follows from R1/R2 and the unmet contract/input criteria,
not from S1 or the checks intentionally deferred to PR 2B. Return to `$cook` to
fix R1 and R2 in small separate commits, then Test the new regressions and the
relevant existing suites, and Review again. No design expansion is required for
these fixes. Implementation, Test report and Plan files were left unchanged in
this Review; only this report and the handoff were written. No push/PR/merge/deploy.
