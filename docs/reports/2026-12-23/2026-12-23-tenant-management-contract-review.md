# Review: Tenant management contract + gateway test (item 1)

- Task ID: `2026-12-23-tenant-management-contract`
- Branch: `docs/tenant-management-contract` (1 commit `5333b43` on `origin/main` @ `40e37cc`, not pushed)
- Inputs: plan `docs/plans/2026-12-23/tenant-management-contract.md`, test report `docs/reports/2026-12-23/2026-12-23-tenant-management-contract-test.md`, handoff `docs/handoffs/2026-12-23-tenant-management-contract.md`, `git diff origin/main...HEAD`
- Reviewer: independent, read-only. Only this report was written. The caller asked for no other writes, so no Review section was appended to the handoff.

## Summary

The change matches the plan's scope: one new contract file, one new test, the CI pin, and the plan, test and handoff docs. It changes no runtime behaviour. Routes and methods are correct. All 24 operations match an Express handler, and all 24 are exactly the Express routes that Kong publishes to `tenant-management-service`. I checked this by replaying the Kong regexes over every `router.<method>()` in the three admin route files (Python). The internal reads are not reachable. Request schemas match the Joi validators in nearly every detail. The success keys match the controllers and services. The permissions are described correctly, including that settings is owner-only in the service.

Two error-semantics inaccuracies would mislead the frontend (Medium). Several smaller precision gaps are Low. The CI pin and the scope check are correct.

**Decision: APPROVE WITH CONDITIONS.** Fix M1 and M2. The Low items are recommended.

## Findings (by severity)

### M1 — Medium — Confirmed defect: 503 is missing from 22 of 24 operations
- **Location:** `contracts/openapi/tenant-management.v1.yaml`. Only `createInvitation` and `resendInvitation` list `'503'`.
- **Finding:** Every operation goes through `verifyToken` (`routes/admin/index.route.ts:9`). That calls `AuthClient.getIdentity`, which POSTs `/internal/auth/introspect`. `helpers/auth.helper.ts` throws 503 when Auth is unreachable, the response is invalid, or the credential is invalid (`AUTH_SERVICE_UNAVAILABLE`, `AUTH_RESPONSE_INVALID`, `AUTH_SERVICE_CREDENTIAL_INVALID`). `createTenant` and `addMember` also call `AuthClient.getAccount`, which can return 503 or 404.
- **Impact:** A frontend generated from the contract treats an Auth outage as an undocumented status.
- **Recommendation:** Add `'503': $ref E503` to every operation. Optionally note the reasonCodes in E503.

### M2 — Medium — Confirmed defect: `acceptInvitation` misstates the error semantics
- **Location:** contract `acceptInvitation.description`, line ~281.
- **Finding:** The contract says "an already used invitation is 409". In `MembershipService.acceptInvitation`, the first lookup filters on `status: "pending", expiresAt > now`. An accepted, revoked, expired or unknown token therefore fails `!invitation` and returns **403** ("Lời mời không hợp lệ hoặc không dành cho tài khoản này!"). 409 occurs only when:
  - two accepts race (`consumed` is null),
  - the caller is already a member, or
  - `QUOTA_USERS_EXCEEDED`.

  These cases also return **403**, not 404: the tenant is inactive or deleted, or the inviter has lost rights. This operation never produces 404.
- **Impact:** The frontend would show "already used" for the wrong status and miss the common case: an old link or a wrong account both give 403.
- **Recommendation:** Rewrite the description as follows.
  - 403: invalid, expired, revoked or used token, email mismatch, inactive tenant, or inviter no longer allowed.
  - 409: concurrently consumed, already a member, or user quota reached.
  - Remove 404, or mark it as not produced.

### L1 — Low — Confirmed: E503's "mail dependency" claim is wrong, and 500 is undocumented
- **Location:** `components.responses.E503` and the create/resend descriptions.
- **Finding:** `helpers/mail.helper.ts` throws a plain `Error`, both for missing SMTP config and for transport failures. `errorResponse` maps that to **500**. An invalid `INVITATION_SECONDS` also produces 500 (`ServiceError(...,500)`). `E500` is defined, but no operation uses it.
- **Recommendation:** Change E503 to "Auth unavailable". Add `'500'` to createInvitation and resendInvitation, which fail on mail problems, or add it to every operation.

### L2 — Low — Confirmed: 413 is undocumented
- **Location:** JSON-body mutations.
- **Finding:** `express.json({ limit: "32kb" })` (`index.ts`) produces `entity.too.large`, which returns **413** (`error.helper.ts`).
- **Recommendation:** Add 413 to the operations that take a body, or add a line to the info description.

### L3 — Low — Concern (strong code evidence): "Nested quota can only be sent as JSON" is likely false
- **Location:** request-body descriptions for createTenant and editTenant, and the handoff ("`quota` lồng chỉ gửi được bằng JSON").
- **Finding:** The lockfile pins `multer` 2.5.0, which depends on `append-field`. `make-middleware.js` calls `appendField(req.body, fieldname, value)`, and `append-field` parses `quota[maxUsers]` into `{quota:{maxUsers:"5"}}`. Joi then converts the string to an integer by default. The test report did not reproduce this case.
- **Recommendation:** Reword to "JSON recommended for `quota`; multipart needs bracket keys `quota[maxUsers]`", or reproduce it before claiming either way.

### L4 — Low — Confirmed: wrong `limit` default for the course list
- **Location:** `components.parameters.limit` (default 20) as used by `listCourses`.
- **Finding:** `CourseService.getCourses` defaults to `limit` 10. Members and invitations default to 20.
- **Recommendation:** Define a separate `limitCourses` parameter with default 10, or drop the default.

### L5 — Low — Confirmed: course read semantics are understated
- **Location:** `listCourses`, `getCourse` and `listCourseStudents` descriptions.
- **Finding:**
  - (a) In `getCourses`, lecturers see only their assigned courses and students only their actively enrolled courses. For these members the `status` filter is forced to `active`.
  - (b) `getCourse` and `listCourseStudents` return **403**, not 404, for a course that does not exist or is deleted (`canAccessCourse` returns false).
  - (c) For `listCourseStudents`, a lecturer must be assigned to the course and the course must be active, not merely have role `lecturer`.
- **Recommendation:** Document these three points.

### L6 — Low — Confirmed: `Tenant.domain` and `Tenant.logo` can be null
- **Location:** `components.schemas.Tenant`.
- **Finding:** Both fields default to `null` in `models/tenant.model.ts`, and `createTenant` writes `domain || null` and `logo || null`.
- **Recommendation:** Add `nullable: true`. Otherwise strict clients will reject real responses.

### L7 — Low — Confirmed: rules separating tenant_admin from tenant_owner are not described
- **Location:** addMember, changeMemberRole, revokeMember, createInvitation, revokeInvitation, resendInvitation.
- **Finding:** Under `MembershipService.canManageRole`, a tenant_admin gets **403** when granting, changing, revoking, inviting or resending for the roles tenant_owner or tenant_admin. For example, the `InvitationCreate.role` enum includes `tenant_admin`, but an admin caller gets 403. Other undocumented behaviour:
  - Demoting or revoking the last owner returns **409**.
  - createInvitation revokes earlier pending invitations for the same email.
  - The `resend` rate limit is per IP only, because there is no body email, and it shares the `invitation` counter with create.
  - `createTenant` (`ownerId`) and `addMember` need an **active** Auth account: `/internal/account/lookup` returns 404 for accounts that are not active, including provisioned `initial` accounts. The contract only says the account must "exist".
- **Recommendation:** Add one line per operation.

### S1 — Suggestion: answer to handoff open question 1.4
`AuthService.provisionAccount` creates new accounts with `status: "initial"` and sends a `set_password` token email (`services/auth-service/services/auth.service.ts:255-280`). This answers part of "how does a new person set a password": they receive a separate set-password email from Auth. Worth stating in the contract or the handoff.

### T1 — Low — Suggestion: the test has no reverse check (Express → Kong → contract)
- **Location:** `test/gateway-tenant-course-config.test.js`, new test.
- **Finding:** The test checks that contract ⊆ Kong and contract ⊆ Express, and hard-codes `operations.length === 24`, which counts contract entries. It never checks that every Express route reachable through Kong is in the contract. A new handler under a published Kong shape would be exposed with no contract and no test failure. Today the sets are equal: my replay found 24 reachable, all in the contract.
- **Recommendation:** Loop over the parsed `express` routes. Where `owners(path, method)` includes `tenant-management-service`, assert the contract has that operation.
- **Smaller gaps:**
  - The GET branch asserts only that csrf is absent. Also assert that origin is absent.
  - Assert that `routes/admin/index.route.ts` mounts all three routers under `/tenant` behind `verifyOrigin, verifyToken, verifyCsrf`. The test currently checks only the `index.ts` mount.
- The remaining logic is sound and I found no false positives. Path parameters are replaced with a 24-hex value, which `[^/]+` matches. The negative cases cover internal reads, trailing slashes, prefixes and extra segments. The OPTIONS ownership check is correct.

## CI pin and scope

- `git hash-object --no-filters .github/scripts/check-auth-scope.sh` = `38625409aa80e8c3c0bf4b51024dcd6c513892e5`. This equals the hash in `.github/workflows/auth-features.yml:60`. ✔
- Pinned blob `ea7f5ece84e3eecf0d9406977838f845d3f2f32c` equals `git ls-files --stage contracts/openapi/tenant-management.v1.yaml` (`100644 ea7f5ece… 0`). ✔ Any later edit to the contract, for example to fix M1 or M2, requires re-pinning both the blob and the script hash.
- `git diff --no-renames --name-only origin/main...HEAD | bash .github/scripts/check-auth-scope.sh` exited **0**. ✔
- **Merge order:** sibling PRs #109–#113 also edit the top pin block of `check-auth-scope.sh` and the workflow hash. Whichever merges second will conflict, and its script hash must be recomputed after rebasing.

## Acceptance criteria

| AC | Status | Evidence |
| - | - | - |
| AC1: contract covers exactly the 24 Kong-published operations | Pass | My Python replay of the Kong regexes: 24 reachable Express routes = 24 contract operations, each owned only by `tenant-management-service` |
| AC2: each operation has a matching Express handler | Pass | The test's route parse; I also read all three route files by hand |
| AC3: internal routes are not published | Pass | The replay shows `my-tenants`, `{t}/detail`, `list`, `detail/{id}` and `stats/{id}` have no owner. `account-admin` belongs to auth-service and has no owner either |
| AC4: mutations declare Origin and CSRF, GET does not | Pass | The test, and `security.middleware.ts`, which skips GET, HEAD and OPTIONS |
| AC5: no regression | Not re-run | No `node_modules` in the worktree, and installing was out of scope. I accept the test report's 58/58 on the strength of its commands |
| Implicit: contract accurate to the code | Partial | See M1, M2 and L1–L7 |

## Verified as accurate (no action needed)
- Body parsing: JSON works through the global `express.json` (mounted before the admin routes), multipart works through `multer().none()`, and urlencoded fails with `"value" is required` because `schema.required()` sees an undefined body.
- Joi schemas: required fields, enums, lengths, patterns, unknown-field rejection (`allowUnknown:false`), and the defaults (`plan` free, course `description` "" and `status` active). The `.min(1)` constraints map to `minProperties: 1`. Not stated in the contract: the quota upper bounds (`maxUsers` ≤ 1e6, and so on) and the trimming and lowercasing transforms. Cosmetic.
- Query validation: rejects unknown keys and ignores valid keys an operation doesn't use (for example `status` on the invitation list).
- Path parameters: an ID that is not 24-hex returns 400 (`validateParams`).
- Permissions:
  - The platform_admin-only operations are correct.
  - tenant_owner and tenant_admin hold `tenant-member-*` and the `course-*` mutations.
  - Any member may call `course-list`.
  - Settings goes through `resolveTenant` only, then `withTenant([tenant_owner])` returns 403.
  - An inactive tenant returns 404 and a non-member gets 403, both from `resolveTenant`.
- Rate limiting: 30 per 900 s per IP and per email on create. 429 sets `Retry-After`.
- Response keys:
  - `tenant`, `membership`, `members`, `pagination`, `invitations`, `course` (detail with `lecturers` and `studentCount`), `courses`, `assignment`, `enrollment` and `students` (active enrollments).
  - accept returns `{code, message, tenantId, role}`.
  - create and resend return the `{id, tenantId, email, role, expiresAt}` projection.
  - `tokenHash` is `select:false` and never returned.
- Invitation email link: `${APP_URL}/accept-invitation#token=<token>`.
- Member data: members carry only `userId`. `search` must be a valid ObjectId, and anything else returns an empty page.
- Session and responses: the cookie is named `tokenAdmin`, consistent with the other contracts. Responses carry `Cache-Control: no-store`. The error envelope matches `errorResponse`.

## Test evidence assessment
The test report lists its commands, and the three mutation runs show that the test fails when Kong, the contract or the handler drift. I did not re-run Node. I did replicate the core matching logic in Python with the same result. Response shapes come from reading the code, not from live responses, as the report itself acknowledges. No validator checks the contract against OpenAPI.

## Remaining risks
- Pre-existing behaviour, out of scope: `createInvitation` and `resendInvitation` revoke earlier pending invitations for the same email inside the transaction. If provisioning or mail then fails, only the new invitation is rolled back, so the earlier invitation stays revoked.
- The Kong regexes are wider than the real routes, as the handoff notes. The backend returns 404 for those extra shapes. This is a matter for the Gateway team.

## Final decision: APPROVE WITH CONDITIONS
Conditions:
1. Fix M1: add 503 to all operations.
2. Fix M2: correct the accept error semantics.
3. Re-pin the contract blob and the script hash after the edits.

Recommended: L1–L7 and T1.
