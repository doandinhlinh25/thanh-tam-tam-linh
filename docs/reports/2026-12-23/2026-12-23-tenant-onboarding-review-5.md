# Review 5 — tenant onboarding (PR #116): follow-up on review 4 fixes

- Branch `feat/tenant-onboarding` at `0c8982d`; `origin/main` = merge-base = `b5e0a72`.
- Range: `git show 0c8982d`.
- Mode: read-only and static (git, grep, python3 YAML parse, CI scope command). No test suite, npm, Docker or downloads. The results in the test report were not reproduced.

## Summary
F1, F2 and F4 are resolved. F3 is only partly resolved: the `list` description now says 10, but the operation's `limit` parameter still declares `default: 20`. CI pins match and the scope check exits 0.

## Status of review 4 findings

### F1 — Resolved
- `memberTenantView` (`services/tenant-service/services/tenant.service.ts:46-58`) is an explicit allowlist: `_id, name, code, domain, description, logo, status, createdAt, updatedAt, role`. `plan` and effective `quota` are added only for `tenant_owner`/`tenant_admin`.
- It is used by `getMyTenants` (`:79`) and `memberTenantDetail` (`controllers/admin/tenant.controller.ts:179`). Those are the only callers of `getMyTenants` and of the view.
- `getTenantById` is unchanged, so platform `detail/{id}`, `stats/{id}`, `changeStatus` and `deleteTenant` still get the full tenant. `updateSettings` does not use either function.
- `effectiveQuota` on the already-effective quota from `getTenantById` is idempotent.
- `MemberTenant` matches the DTO. Every emitted key is declared, so `additionalProperties: false` is correct. The required keys are always present, `domain` and `logo` are nullable, and `plan`/`quota` are optional. Both operations reference it, and no `TenantWithRole` reference remains.

### F2 — Resolved
`byRole` and `byStatus` are arrays of `{_id, count}`, matching the aggregations in `getTenantStats`. `tenant` is described (see S1).

### F3 — Partly resolved (Low, confirmed defect)
- **Location**: `contracts/openapi/tenant-management.v1.yaml:131` (`/api/v1/admin/tenant/list` uses `#/components/parameters/limit`, which has `default: 20`, around line 1671).
- **Finding**: the description says "Default page size 10", as `getTenants` does (`Number(params.limit) || 10`; the controller passes `undefined`), but the parameter schema says 20. The contract contradicts itself.
- **Impact**: generated clients or docs take the wrong default.
- **Recommendation**: point `list` at the existing `#/components/parameters/courseLimit` (same shape, default 10), or add a `tenantListLimit` parameter. Do not change the shared `limit`: `my-tenants` really defaults to 20. Then re-pin `tenant_management_blob` in `check-auth-scope.sh` and the script hash in `auth-features.yml`.

### F4 — Resolved
The fixture's `fullName` is "Onb Lecturer" (email unchanged), and owner and student both assert `[{ fullName: "Onb Lecturer" }]`. No other assertion depends on the old name.

## Test assertions
They are meaningful: a raw document carries `createdBy`, `search`, `revision` and `deleted`, so returning it would fail the denylist checks and the student/lecturer `quota` checks. The owner case proves `plan` and `quota` are present.

## Suggestions (non-blocking)
- **S1 — Low**, contract `TenantStats.tenant`: it is called "summary" and typed `object`, but the service returns the full tenant with effective quota. Use `$ref: '#/components/schemas/Tenant'`.
- **S2 — Low**, `test/platform.integration.ts` (member view block): the student detail does not assert that `plan` is absent, `tenant_admin` is not exercised, and a denylist would miss a newly leaked field. An exact `Object.keys` comparison for the student and owner views would cover the first and last.
- **S3 — Low, concern, existing before this branch**: `editSettings` (`controllers/admin/tenant.controller.ts`, `PATCH {tenantId}/settings`, already routed by Kong on `main`) returns the raw tenant document, including `quotaOverrides`, `createdBy`, `search` and `revision`, to the `tenant_owner`. The exposure is limited to the owner. Consider `memberTenantView(tenant, "tenant_owner")` in a follow-up; it is out of scope here.

## CI pins and scope
- `git hash-object --no-filters .github/scripts/check-auth-scope.sh` = `ff338a9739d0742f75000216e0e7df57e23fb850` = `auth-features.yml:60`.
- Index blobs equal the pins: `tenant.service.ts` `1fdddc8c…`, `routes/admin/tenant.route.ts` `b39627d1…`, contract `a9465823…` (`tenant_management_blob`).
- `git diff --no-renames --name-only origin/main...HEAD | bash .github/scripts/check-auth-scope.sh` → exit 0.
- The working tree was clean before this report was written.

## Decision: APPROVE WITH CONDITIONS
Condition: fix the `list` limit default in the contract (F3) and re-pin. S1–S3 are optional.
