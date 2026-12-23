# Review 4 — tenant onboarding (PR #116): Kong management reads and the #115 merge

- Branch: `feat/tenant-onboarding` at `516933a` (worktree `thanh-tam-tam-linh-be-onboard`)
- Range reviewed: `git diff f55f4f1 HEAD` (after review 3's APPROVE). Net PR effect checked with `git diff origin/main...HEAD`. `origin/main` = merge-base = `b5e0a72` (#115).
- Mode: read-only. No tests, npm, Docker or downloads were run. Checks were static: git, grep, a python3 simulation of the Kong regexes, and the CI scope command.

## Summary

The #115 merge is clean. The auth `lookup-many` route, controller and `AccountService.getDisplayAccounts`, plus the tenant `AuthClient.withAccounts`, `course.service.ts`, the tenant controllers and the auth/tenant service tests, are byte-identical to `origin/main`. No duplicate route, leftover helper or conflict marker remains. The CI pins match, and the scope check exits 0.

The new Kong route is exact and does not overlap other routes. Its access control matches the service: `list`, `detail/{id}` and `stats/{id}` need `checkPermission` (platform_admin), `my-tenants` needs any session, and `{tenantId}/detail` needs `resolveTenant` (an active membership in an active tenant).

One new issue comes from publishing these routes. `my-tenants` and `{tenantId}/detail` return the **raw tenant document** to every member, students included, and now do so through the internet-facing gateway. The public `/api/v1/tenants` reads use an allowlist DTO. The contract also says, wrongly, that `my-tenants` carries "the same data as /api/v1/tenants". Two smaller contract mismatches exist on `list` and `stats`.

## Findings (by severity)

### F1 — Medium — Concern (information disclosure, new exposure): member reads return internal tenant fields
- **Location**: `services/tenant-service/services/tenant.service.ts:44-64` (`getMyTenants`), `:256-262` (`getTenantById`) used by `controllers/admin/tenant.controller.ts:176-183` (`memberTenantDetail`). Now published by `infrastructure/gateway/kong/kong.yml:222-227`.
- **Finding**: both return `Tenant.find(...).lean()` spread with the effective quota. Any active member, including a student, receives `quotaOverrides`, `quotaPolicyVersion`, `quota` (commercial limits), `plan`, `createdBy` (the platform admin's account id), `search`, `deleted`/`deletedAt` and `revision`. `my-tenants` also lists inactive and suspended tenants.
- **Comparison**: the public reads project `{_id, code, name, description, status, createdAt, updatedAt}` and only return active tenants (`repositories/public-tenant-course.repository.ts:15,19`). Their test is named "DTO projections drop Mongo/private fields".
- **Impact**: the data does not cross tenants. But low-privilege members can now read platform and commercial metadata from the public gateway. Before this branch these handlers were reachable only inside the network (`/admin`, `/api/v1/admin` not routed by Kong).
- **Recommendation (smallest fix)**: project a member DTO in `getMyTenants` and in `memberTenantDetail`, for example `_id, name, code, domain, description, logo, status, createdAt, updatedAt` plus `role`. Return `plan` and `quota` only to `tenant_owner`/`tenant_admin`. Never return `quotaOverrides`, `createdBy`, `search`, `deleted*` or `revision`. Then fix the contract text. The FE does not consume these endpoints yet (`grep` of `apps/web/src` finds no `my-tenants`, `/detail` or `quota` use for them), so the change costs little now. Alternative if accepted as is: remove "Same data as /api/v1/tenants" from the contract and record the decision explicitly.

### F2 — Low — Confirmed defect (contract): `TenantStats.byRole` / `byStatus` typed as object
- **Location**: `contracts/openapi/tenant-management.v1.yaml`, `components.schemas.TenantStats`. Service: `tenant.service.ts:365-400`.
- **Finding**: the service returns aggregation arrays (`[{ _id: <role|status>, count }]`), but the contract says `type: object`. `stats.tenant` is also returned but not described (additionalProperties allows it).
- **Recommendation**: type both as `array` of `{_id: string, count: integer}` and add `tenant: $ref Tenant`.

### F3 — Low — Confirmed defect (contract): `listTenants` default page size
- **Location**: contract `/api/v1/admin/tenant/list` description ("Default page size 20") and the shared `limit` parameter (`default: 20`). Service: `tenant.service.ts` `getTenants` (`Number(params.limit) || 10`).
- **Recommendation**: say "Default page size 10" for `list`, or change the service default to 20.

### F4 — Low — Suggestion (test coverage): the e2e no longer covers a present lecturer name
- **Location**: `test/platform.integration.ts` ~1541-1545.
- **Finding**: the fixture lecturer is `fullName: "onb-lecturer"` with email `onb-lecturer@example.com`. Under #115's rule the name equals the email's local part, so it is omitted, and both assertions are now `[undefined]`. The assertions are correct, but this e2e now only proves the omission. The positive path (a lecturer `{fullName}` with no email) is covered only by the stubbed `services/tenant-service/test/internal.integration.test.ts` from #115.
- **Recommendation**: give the lecturer fixture a distinct name (e.g. `"Onb Lecturer"`), assert `[{ fullName: "Onb Lecturer" }]` for both owner and student, and keep one email-derived case if desired.

### Non-findings (verified)
- **Kong regex** `~/api/v1/admin/tenant/(my-tenants|list|detail/[^/]+|stats/[^/]+|[^/]+/detail)$`:
  - Simulated against every route in `kong.yml`. Each of the five operations matches only `tenant-management-reads`.
  - `{id}/settings`, `{id}/courses/detail/{id}`, `members/list` and `invitations/accept` still match only their own routes.
  - `list/extra` and `stats/{id}/x` match nothing.
  - Odd paths such as `list/detail` or `my-tenants/detail` reach `resolveTenant`, which returns 400 (invalid ObjectId).
  - Methods (`GET, HEAD, OPTIONS`) do not collide with `tenant-management-tenant` (`POST, PATCH, DELETE, OPTIONS`). A shared OPTIONS on distinct paths is harmless.
  - No plugins, consistent with the sibling routes and with the service, which has no global plugins.
- **Authentication chain**: `routes/admin/index.route.ts` applies `verifyOrigin, verifyToken, verifyCsrf`. GET, HEAD and OPTIONS bypass Origin and CSRF, as on the other read routes. `checkPermission('tenant-list'|'tenant-stats')` admits only `platformRole === "platform_admin"`.
- **Merge**:
  - `git diff origin/main HEAD` is empty for `services/auth-service/{routes,controllers,services/account.service.ts,test}`, `services/tenant-service/{helpers,services/course.service.ts,test}` and the course/membership controllers.
  - `internal.route.ts` registers `/account/lookup-many` once, with no Joi.
  - `membership.service.ts` differs from main only by this branch's 1.4/1.5 changes (invitation mail, platform-issued owner invitation).
  - `grep` finds no stale `AuthClient.getAccounts` or `lookupMany`. The remaining `AccountService.getAccounts` is the pre-existing admin list.
- **Onboarding test vs #115 semantics**:
  - `account === undefined` for a deleted account (withAccounts returns the row unchanged) is correct.
  - The lecturer omission is correct (see F4).
  - `lookup-many` has no `status` key, which is correct because it selects only `email fullName`.
  - Removing the duplicate-id 400 assertion is correct, because #115 de-duplicates.
  - `stats.members.total === 3` holds, because the "gone" member is added later.
- **Contract AccountSummary/AccountName**: matches `withAccounts`. AccountSummary is left out when Auth fails or the account is deleted, and the super admin has no email. AccountName carries a name only, never an email, and is omitted when the name equals the email's local part.
- **CI**:
  - `git hash-object --no-filters .github/scripts/check-auth-scope.sh` = `3c065d84…` = `auth-features.yml:60`.
  - `tenant.service.ts` `10f3c525…`, `routes/admin/tenant.route.ts` `b39627d1…` and the contract `e717d638…` (`tenant_management_blob`) equal `git ls-files --stage`.
  - `member_names_blob` for the contract (`cf638f4a…`) is stale but harmless, because the `tenant_management_blob` block admits the file.
  - `git diff --no-renames --name-only origin/main...HEAD | bash .github/scripts/check-auth-scope.sh` → **exit 0**.

## Requirement coverage
| Item | Status |
|---|---|
| Reads published via Kong (user request "PR 116 có api rồi nhưng chưa qua kong") | Met (route, contract 30 ops, gateway test, platform e2e block) |
| Access control per read | Met (code-verified) |
| No data leak beyond existing public reads | **Not met**: F1 |
| #115 merge keeps main's implementation, no duplicates | Met |
| Contract accuracy for 5 new ops | Partially met (F1 wording, F2, F3) |
| CI pins / scope | Met |

## Test evidence
The gateway config test (`test/gateway-tenant-course-config.test.js`) would fail if a contract operation lost its Kong owner, or if the negative paths gained one. The platform block checks 200/403 and roles. No test asserts which fields the member reads return, so F1 is untested. I did not re-run the suites; the test report's results were not reproduced.

## Remaining risks
- Field exposure (F1) until a DTO is applied.
- Live Kong routing was not re-verified by this review.

## Decision: APPROVE WITH CONDITIONS
Conditions:
1. Resolve F1: project a member DTO for `my-tenants` and `{tenantId}/detail`, or get an explicit product/security sign-off to keep raw fields, and correct the "Same data as /api/v1/tenants" text in either case.
2. Fix contract F2 and F3. Re-pin `tenant_management_blob` after changing the contract, and the tenant.service blob if F1 touches it.
3. Optional: F4.
