# Scout: public Tenant/course contract and gateway

Date: 2026-12-11. Task ID: `2026-12-11-public-tenant-course-contract`.
Stage: Scout complete; contract/design/implementation are not approved yet.

## 1. Request and scope

> “push và tạo PR và bước tiếp theo 2. Chốt public Tenant/course contract và route gateway ... mà nhớ phải sync main github”

**Verified user requirements:** publish the reviewed local Auth work, begin step 2
from fresh GitHub main, split implementation into small PRs/commits, and build
services one at a time to avoid OOM. These requirements come from this conversation.

PR A publication was completed separately: [PR #37](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/37),
head `770f2b5`. Its one-line workflow scope correction is not a Tenant/course change.
This report covers read-only discovery of step 2. A clean worktree/branch was
prepared for the explicitly requested main sync before the scoped investigation.
Scout then changed no application, contract, configuration, dependency or Git state;
its only writes are this report and its handoff.

## 2. Relevant project overview

- **Verified:** Tenant is Express/TypeScript/Mongoose, with separate Auth identity
  introspection and Tenant-owned membership, course, enrollment and lecturer
  assignment models. Root workspaces cover Node packages/services, not the FE
  (`package.json:4`, `services/tenant-service/package.json:7`,
  `services/tenant-service/helpers/auth.helper.ts:12`).
- **Verified:** React/Vite FE and Auth integration exist now. Student/teacher/admin
  workspace data remain demo fixtures. The October discovery document and parts
  of root AGENTS/architecture still describe an empty FE/Identity-owned auth;
  those are historical descriptions, not current capability evidence
  (`apps/web/package.json`, `apps/web/src/app/App.tsx:49`,
  `docs/engineering/frontend-api-map.md:3`,
  `docs/engineering/frontend-skill-discovery.md:3`).
- **Verified:** Current course metadata and permissions exist in Tenant, but a
  public versioned tenant/course browsing contract is absent. The existing
  `tenant-authorization.v1.yaml:5` contract is service-authenticated and internal;
  dashboard has its own public operation (`contracts/openapi/dashboard.v1.yaml:6`).
  Evidence: enumerated every OpenAPI `paths` entry with `rg -n '^  /'`.

## 3. Git state and remote baseline

| Item | Verified state / evidence |
| --- | --- |
| GitHub main | `a5002d234f6655d39a2832fe1c40eac4e713825f`, fetched with `git fetch origin main` and independently matched by `git ls-remote origin refs/heads/main`; rechecked during this turn |
| Latest main change | PR #34 Chat observability merge `a5002d2`, after `25da2fd`; previous discovery used `f892dff` (`git log -10 --oneline`) |
| Step 2 branch | `feat/public-tenant-course-contract`, HEAD exactly `a5002d2`, initially clean and tracking `origin/main` |
| Step 2 worktree | `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-tenant-course` |
| Existing main worktree | `/home/thanh/Documents/1.Projects/thanh-tam-tam-linh`, local `main` at `365ca45`, behind remote by 60 commits, with existing untracked user work; preserved without pull/reset/clean |
| PR A | `feat/local-auth-runtime` pushed at `770f2b5a002f40d8799cc26c12fe51582ce59001`; PR #37 OPEN, mergeable but checks BLOCKED; no merge performed |
| Other open PR | #35 `fix/chat-service-hardening` remains open (`gh pr list --base main --state open`) |

`git status --short --branch`, `git branch -vv`, `git log -10 --oneline` and
`git worktree list` were recorded. Other worktrees/branches were not modified.
Step 2 has no dependency on unmerged PR #37 code; its local Auth profile is absent
from this fresh main baseline.

## 4. Relevant files

| File / evidence | Responsibility |
| --- | --- |
| `services/tenant-service/index.ts:26` | CORS, JSON, cookies, no-store, route mounting, error boundary |
| `services/tenant-service/routes/admin/index.route.ts:9` | Legacy browser Origin/session/CSRF middleware chain |
| `services/tenant-service/routes/admin/tenant.route.ts:14` | My tenants, member tenant detail, settings and platform tenant lifecycle |
| `services/tenant-service/routes/admin/course.route.ts:25` | Course list/detail plus separate management operations |
| `services/tenant-service/controllers/admin/tenant.controller.ts:151` | Existing tenant read response shapes |
| `services/tenant-service/controllers/admin/course.controller.ts:33` | Existing course read response shapes |
| `services/tenant-service/services/tenant.service.ts:27` | Current membership-scoped tenant query |
| `services/tenant-service/services/course.service.ts:38` | Current course permission predicate; list at line 125 and detail at line 164 |
| `services/tenant-service/middlewares/tenant/tenant.middleware.ts:9` | Active tenant/current active membership resolution |
| `services/tenant-service/helpers/auth.helper.ts:14` | Auth dependency/session failures and trusted account projection |
| `services/tenant-service/models/` | Tenant, membership, course, assignment and enrollment persistence models |
| `contracts/openapi/tenant-authorization.v1.yaml:1` | Existing internal context/course authorization, not a public browser contract |
| `infrastructure/gateway/kong/kong.yml:29` | Exact public dashboard route; legacy Tenant route at line 115 |
| `infrastructure/gateway/opa/policies/authz.rego:5` | Default deny; no verified identity-based allow rule |
| `test/platform.integration.ts:594` | Direct Auth/Tenant membership/course ACL integration coverage |
| `test/platform.integration.ts:1117` | Revocation and enrollment-clearing regression |
| `test/gateway-auth-config.test.js:57` | Exact gateway Auth routes and preserved OPA guards |
| `infrastructure/gateway/test/compose.yaml:43` | Real Auth/Kong fixture; currently no Tenant service/database app user |
| `apps/web/src/shared/api/apiClient.ts:15` | Shared-envelope decoder; not compatible with legacy Tenant shapes |
| `apps/web/src/shared/api/httpTransport.ts:12` | Credentialed public-origin HTTP transport |
| `apps/web/src/shared/domain/types.ts:86` | Demo Course type; not a production DTO |
| `.github/workflows/auth-features.yml:47` | Dependency-scope allowlist requiring explicit future path additions |

No nested AGENTS.md was found in the live tracked tree (`rg --files -g AGENTS.md`).
Node conventions are in `docs/development/coding-conventions.md`; service/database
ownership is in `docs/architecture/service-boundaries.md`.

## 5. Existing behavior and conventions

### Legacy read surface (verified, not publicly routed)

All paths below inherit `/admin` + `/tenant` from route mounting. Their handlers
return HTTP 200 on success, with the payloads below; they do not use the shared
`successful/data/error` envelope (`tenant.controller.ts:151`,
`course.controller.ts:33`).

| Existing GET path | Access / result |
| --- | --- |
| `/admin/tenant/my-tenants` | Auth-verified actor; active, nondeleted memberships; `{code, tenants, pagination}`; role attached per tenant |
| `/admin/tenant/{tenantId}/detail` | Active tenant/current active membership; `{code, tenant, role}` |
| `/admin/tenant/{tenantId}/courses/list` | Active tenant/current membership; role-scoped courses; `{code, message, courses, pagination}` |
| `/admin/tenant/{tenantId}/courses/detail/{id}` | Reuses `canAccessCourse(..., course:read)`; `{code, message, course}` including raw lecturer assignment records and student count |

**Verified permission rules** (`course.service.ts:56`, `:125`):

| Tenant role | Course reads |
| --- | --- |
| tenant_owner / tenant_admin | All nondeleted courses in an active tenant, including draft/archived |
| lecturer | Active courses with an existing lecturer assignment |
| student | Active courses with active enrollment |
| platform_admin without membership | No implicit tenant/course access; platform permissions only cover tenant lifecycle |

Current membership/tenant/course status is checked on requests; browser role or
`X-User-Id` is not the identity authority. `AuthClient.getIdentity` introspects
the session with a server-only service credential. It maps only the verified
session-invalid Auth failure to 401 `SESSION_INVALID`; Auth outage/malformed reply
or service-credential failure maps to 503 (`auth.helper.ts:34`, `:77`).
Auth cookie is `tokenAdmin`, HttpOnly, SameSite Strict, Secure in production,
Path `/` (`services/auth-service/controllers/admin/account.controller.ts:9`).
Reads skip Origin/CSRF checks, while legacy writes require both
(`services/tenant-service/middlewares/security.middleware.ts:15`, `:33`).

### Query, DTO and error gaps (verified)

1. `getMyTenants` filters active memberships and nondeleted tenants, but **does
   not filter tenant.status**. Inactive/suspended tenants can therefore appear
   in the selector even though detail/course resolution requires an active tenant
   (`tenant.service.ts:27`, `tenant.middleware.ts:14`). Whether public lists omit
   these tenants or show an explicitly disabled row is an **open product decision**.
2. Legacy tenant/course results spread raw lean Mongo records (`_id`, model
   metadata, search/deletion/revision/creator fields where present). Tenant DTOs
   also carry plan/quota; course detail carries lecturer assignment user/actor
   references. A stable public projection is **not implemented**. Public field
   selection/privacy needs a decision, not a blind route alias
   (`tenant.service.ts:44`, `course.service.ts:174`, model schemas).
3. Existing pagination is page-based: page >= 1, limit 1..100, maximum page
   1,000,000; defaults 20 for my-tenants and 10 for courses. Empty total yields
   totalPages=0. Lists sort only by createdAt descending, without an ID tie-break
   (`query.middleware.ts:6`, `tenant.service.ts:35`, `course.service.ts:137`).
4. Shared legacy query validation permits role/status/plan keys for multiple
   unrelated handlers. Some are ignored. Nonmanager course list forces status
   active even if a caller supplied another status. Search is limited to 100
   characters and is escaped before regex matching (`query.middleware.ts:6`,
   `course.service.ts:140`). Public per-operation query semantics are **unsettled**.
5. Many legacy validation/ACL errors have only `{code:error,message}`; reasonCode
   is optional. Missing/inactive tenant currently yields 404, nonmembership 403,
   and denied/missing course detail 403 (`tenant.middleware.ts:12`,
   `course.service.ts:164`, `helpers/error.helper.ts:15`). Public error codes and
   non-disclosure behavior need to be specified. Generic gateway 404/5xx must not
   be treated as proof of an expired user session.
6. FE's `Course` expects demo documentCount/studentCount and formatted display
   dates. Tenant course list supplies neither documentCount nor studentCount;
   only detail computes studentCount. Production FE must not synthesize these
   metrics or reuse demo records as server DTOs (`types.ts`,
   `course.service.ts:153`, `:164`).

### Gateway and deployment boundary (verified)

- The old `/api/tenants` prefix targets tenant-service without rewriting to its
  legacy `/admin/tenant` handlers and has an OPA plugin. OPA defaults deny; the
  plugin forwards no identity headers by default. This is not a usable public
  tenant/course browser route (`kong.yml:115`, plugin `schema.lua`, `authz.rego:5`).
- Public versioned dashboard already uses a separate Tenant service entry with
  exact regex path, HTTPS, no strip, bounded timeouts, retries=0. Tenant itself
  validates current session and scope (`kong.yml:29`, `reporting.route.ts:51`).
- Static route matching found no GET route for `/api/v1/tenants`, tenant detail,
  tenant-scoped course list or course detail. `/api/v1/tenants/{id}/dashboard`
  matches `tenant-dashboard`. These example missing paths are **candidate naming
  only**, not newly approved operations.
- A new route decision must preserve Auth paths, current OPA-denied legacy routes,
  private admin/internal endpoints and precise allowed methods. Choosing a new
  service-authorized exact route versus an expanded OPA design belongs to
  Brainstorm; no authorization policy was relaxed here.
- Existing HTTPS fixture starts Auth/Mongo/Kong/OPA and clients, but no Tenant.
  Its Mongo bootstrap creates only the Auth runtime app user. A genuine public
  Tenant gateway E2E needs real Tenant plus its separate database user/config;
  static matching or direct Tenant requests alone cannot prove that boundary
  (`infrastructure/gateway/test/compose.yaml`, `test/mongo-init.js`).
- Main's Auth workflow allowlist does not admit arbitrary new Tenant route/DTO/
  controller/contract files. Add only the paths actually selected by an approved
  Plan; otherwise CI rejects them (`.github/workflows/auth-features.yml:47`).

## 6. Commands and baseline evidence

Available commands, verified from manifests:

- Root Node: `npm run build`, `npm run typecheck`, `npm test`;
  `npm run test:platform`, `npm run test:auth-features`,
  `npm run test:actor-delegation`, `npm run test:operations`.
- Tenant: `npm run build --workspace @saas/tenant-service`,
  `npm run typecheck --workspace @saas/tenant-service`; no Tenant workspace test
  script exists. Root integration suites cover it.
- Gateway: `npm run gateway:auth:check`, `npm run test:gateway-auth` and
  `node --test test/gateway-auth-config.test.js test/operations-config.test.js`.
- FE, independently: `npm --prefix apps/web run typecheck`,
  `npm --prefix apps/web run build`, `npm --prefix apps/web run test -- --run`,
  `npm --prefix apps/web run test:e2e`. No root/FE lint script was found.

Scout baseline results:

| Check | Result and practical limit |
| --- | --- |
| Fetch / ls-remote / HEAD comparison | PASS; step 2 HEAD is fresh GitHub main `a5002d2` |
| Initial clean state / `git diff --check` | PASS; before Scout writes no tracked/untracked changes in new worktree |
| OpenAPI path and source route inspection | Missing public Tenant/course browsing contract and handlers verified |
| Static Kong route-match probe using parsed production YAML | Four candidate browser reads have no route; existing dashboard matches |
| Root package-lock byte comparison with PR A worktree | Identical; reused existing YAML dependency read-only via NODE_PATH |
| `NODE_PATH=/home/thanh/Documents/1.Projects/thanh-tam-tam-linh-local-auth/node_modules node --test test/gateway-auth-config.test.js test/operations-config.test.js` | Exit 1: 12 passed, 1 failed during module loading because ESM import of mongoose cannot resolve in the new dependency-free worktree. NODE_PATH resolves CommonJS YAML but not ESM. No code defect inferred, no test skipped or reported green |
| Local build/typecheck/service startup/new E2E | Not run in Scout; no dependencies installed and no Docker/service builds started |

PR #37 publication evidence is distinct from the new Scout baseline:

- At `770f2b5`, remote gateway-auth PASS; Auth allowlist/build/full Node regression/
  typecheck PASS. Document Maven dependency fetch failed with HTTP 429; a single
  failed-job rerun (attempt 2) repeated HTTP 429 before tests could run.
- Operations run `48705405467` repeats the earlier run `48703966804`:
  523 Python tests pass, 2 fail, 2 skip. Failures are cancellation before Retrieval
  and the pinned Retrieval contract checksum. Test/lifecycle/contract Git blob IDs
  match current main for the failing paths. Prior 2026-12-10 readiness artifacts
  had already recorded the same two failures. The cancellation root cause remains
  **Unknown**; the checksum mismatch is directly verified.
- `node --test test/gateway-auth-config.test.js` on the PR A worktree after its
  allowlist edit passes 9/9. PR #37 is OPEN and mergeable, but its CI is **not green**.
  No merge or Chat/Retrieval patch is claimed.

## 7. Constraints, risks and open decisions

**Confirmed constraints:** keep user work; sync remote main; separate PRs and small
commits; sequential service builds; stage gates in AGENTS/workflow; no invented
LMS/streaming/API behavior; no source/config changes during step 2 Scout.

**Decisions required before Plan:**

- Initial scope: authenticated tenant/course reads for selection/navigation, or
  also course CRUD/members/invitations/enrollment? Recommendation: reads first.
- Public path naming and precise allowed GET/HEAD/OPTIONS behavior.
- Public DTO fields, identifier naming, envelope, stable timestamps, optional
  capability fields and metrics. Do not assume legacy Mongoose serialization or
  demo types are a contract.
- Active-only tenant list versus visible but disabled inactive/suspended rows.
- Tenant/course 403 versus 404, machine-readable reason codes, validation and
  Auth outage/session-invalid distinction.
- Per-operation filtering, role-specific status behavior, empty results, maximum
  page/size and deterministic pagination ordering.
- Service-owned current-session/ACL enforcement on exact routes versus a broader
  verified-identity OPA integration. Existing deny-all policy cannot simply be
  removed to expose a legacy prefix.

**Unknowns:** production rollout topology/credentials; live browser tenant/course
evidence; accepted payload/privacy policy; exact cancellation-test root cause.
No production capability, security approval or owner consent is inferred.

**Material risks:** raw model exposure, incorrect role mapping from platformRole,
stale selector access after revocation, cross-tenant/course selectors, empty versus
outage confusion, pagination gaps during mutation, workflow scope rejection,
false E2E confidence from mocks, and inherited CI failures. Plan must specify the
tests and resource-isolated runtime needed to verify these.

## 8. Recommended next step

Continue to `$brainstorm` to agree a minimal versioned read API with explicit DTOs,
current Auth/Tenant/CourseService authorization and exact HTTPS gateway routes.
Treat this as a proposal, not an approved design.

Proposed review sequence: first a contract + Tenant read implementation PR with
direct Auth/Tenant contract/ACL tests, then a gateway + isolated real Tenant HTTPS
E2E PR. FE tenant/course integration follows that verified handoff. Each Cook
stage should commit small completed units and build each service sequentially.

Per AGENTS and Scout, stop here until the user selects the next stage. Scout
created only the report and living handoff in this worktree; no step 2 code,
configuration, contract, dependency, commit, push or new PR was produced.
