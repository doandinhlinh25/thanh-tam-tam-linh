# Review 2 (follow-up): Tenant onboarding fixes (c0ef1bc)

- Branch: `feat/tenant-onboarding`. Base of the fixes: `6afb79a`. Fix commit: `c0ef1bc`. `origin/main` = `96aff71`.
- Previous review: `docs/reports/2026-12-23/2026-12-23-tenant-onboarding-review.md` (APPROVE WITH CONDITIONS).
- Method: read-only. I read `git show c0ef1bc` and the surrounding code (membership accept and invite flows, notification outbox and context check, Auth `provisionAccount`, `checkPermission`, the activity-audit architecture doc). I parsed the contract and Kong with python and ran the CI pin and scope checks. I did not run the test suites. Test results below come from the test report.

## Summary

The fixes address M1, M2 and L1–L7 in substance. The reissue route is platform-admin only. The compensation now keeps the original error and is covered by an integration test. The CI pins and the scope gate check out. I found two new Medium items:

1. A race in `issueOwnerInvitation` can leave several valid owner invitations.
2. The contract change that makes `account` required is wrong for four write endpoints.

There are also several Low items. No Critical or High findings.

## Verified checks

| Check | Result |
| - | - |
| `git hash-object --no-filters .github/scripts/check-auth-scope.sh` | `98515827aa47…`, which equals the pin in `.github/workflows/auth-features.yml:60` ✔ |
| Pinned blobs vs `git ls-files --stage` | `tenant.service.ts` `e42b3d49…` ✔, `routes/admin/tenant.route.ts` `b39627d1…` ✔, `tenant-management.v1.yaml` `59546974…` ✔ |
| `git diff --no-renames --name-only origin/main...HEAD \| bash .github/scripts/check-auth-scope.sh` | exit 0 ✔ (25 files) |
| Contract operation count | 25, which matches `assert.equal(operations.length, 25)` ✔ |
| Kong regex | `/api/v1/admin/tenant/owner-invitation/<id>` matches only `tenant-management-service/tenant-management-tenant` (POST/PATCH/DELETE/OPTIONS) ✔ |
| Permission | `tenant-edit` is in `platformPermissions` and allowed only for `platformRole === "platform_admin"` (`middlewares/admin/auth.middleware.ts:18-31`). The test asserts 403 for a tenant owner ✔ |
| Body validation | `tenantValidate.ownerInvitation`: Joi `{ email: trim().lowercase().email().max(254).required() }`, unknown keys rejected ✔. Param `:id` has no `validateParams` (same as `edit/:id`). The service checks `ObjectId.isValid` and a bad id gives 400 or 404. Acceptable. |
| Fake SMTP `mailfail` | The rule only affects `RCPT` in command mode and only addresses containing `mailfail`. That string appears only in the new compensation step. It is file-local to `test/platform.integration.ts`. The pre-inserted account copies `u.owner`, so it is not `initial` and Auth sends no set-password mail. That means the tenant-service `sendMail` branch is the one being exercised, as intended ✔ |
| Docs | README and `.env.example` now say `SET_PASSWORD_TOKEN_SECONDS` covers every first-time `set_password` token, and that invalid values give 500. Matches `account.service`/`auth.service` ✔ |
| git status | clean before this report |

## Status of earlier findings

| ID | Status | Notes |
| - | - | - |
| M1 owner-less tenant stuck | **Resolved** (see N1) | `POST /admin/tenant/owner-invitation/:id`, platform admin only. It returns 409 when an active owner exists and 404 for deleted or unknown tenants, and it revokes earlier platform owner invitations. Tested: 403 for non-platform callers, the old token rejected, 409 after acceptance. |
| M2 compensation untested/fragile | **Resolved** | The inner try/catch keeps the original error. The integration test asserts 5xx, no tenant, no pending invitation, and a retry with the same code returning 200 (mutation reported FAIL). The compensation failure is swallowed silently (N4). |
| L1 provisioning before tenant write | **Resolved** | The tenant is written first, so a duplicate code or quota rejection no longer provisions an account. A set-password email can still go out when the invitation email itself fails afterwards. That is inherent and acceptable. |
| L2 no outbox enqueue | **Resolved** | Enqueue is gated on `NOTIFICATION_EVENTS_ENABLED`. It happens before the mail (N5). |
| L3 docs | **Resolved** | |
| L4 sequential Auth batches | **Partially** | `Promise.all` across batches, but concurrency is unbounded (N6). There is still no "Auth down → 503" test (acknowledged in the handoff). |
| L5 contract nits | **Resolved, but over-corrected** | `tenantId` was added to the owner invitation ✔. Making `account` required is wrong for write responses (N2). |
| L6 test gaps | **Mostly resolved** | Added: `account: null`, the `password_reset` window, compensation, reissue. Still missing: a 503 test, a batch-over-100 test, and a tenant admin acting on a platform invitation. |
| L7 mail recovery hint | **Resolved** | |

## New findings

### N1 — Medium — Concern — Concurrent reissues can leave several valid owner invitations, and so several owners
- **Location:** `services/tenant-service/services/tenant.service.ts`, `issueOwnerInvitation` (tx1 checks and revokes; `provisionAccount` runs outside any transaction; tx2 creates). Also `membership.service.ts` `acceptInvitation` (the platform-issued branch).
- **Finding:** The owner check and the revoke happen in tx1. The new invitation is created in tx2, after the Auth call, and tx2 checks nothing again. Take two reissue requests that overlap, for example a double-click, two admins, or a quick correction of a mistyped email while the first request waits on SMTP or Auth. Both tx1 transactions commit, one after the other because of the revision bump. Then both tx2 transactions create pending platform owner invitations. `acceptInvitation` skips the inviter check for platform-issued owner invitations and does not check whether the tenant already has an active owner. Both recipients can therefore become `tenant_owner` whenever `maxUsers ≥ 2`. With `maxUsers = 1` the pending-quota check happens to block the second acceptance.
- **Impact:** An unintended account, possibly the mistyped one, gets owner rights. This is narrow and timing-dependent, but it is an authorization outcome.
- **Evidence:** tx2 has only `TenantInvitation.create`, `recordActivity` and the enqueue. It has no tenant `$inc revision`, no owner check and no revoke.
- **Recommendation:** Move the check and revoke into tx2: bump the tenant revision, check again that there is no active owner, revoke the other pending platform owner invitations, then create. Keep tx1 as an early 404/409 pre-check, or drop it. As defence in depth, make `acceptInvitation` reject a platform-issued owner invitation when the tenant already has an active owner. This also fixes N3.

### N2 — Medium — Confirmed defect — `account` marked required where write responses do not return it
- **Location:** `contracts/openapi/tenant-management.v1.yaml`, the `required` lists of `Membership`, `LecturerAssignment` and `Enrollment` (≈ lines 1685, 1758, 1787).
- **Finding:** These schemas are also the 200 bodies of `POST members/add`, `PATCH members/{memberId}/role`, `POST courses/{courseId}/assign-lecturer` and `POST courses/{courseId}/enroll`. Those handlers return the raw document: `MembershipService.addMember` and `updateRole`, and `CourseService.assignLecturer` and `enrollStudent`. Only the list and detail paths go through `withAccounts`. The contract now promises a field that those responses never contain.
- **Impact:** The frontend is being built in parallel. Generated types, or a strict validator, would treat `membership.account` as always present after add or role change, which leads to runtime errors or a failed contract check.
- **Recommendation:** Keep `account` optional in the base schemas and require it only in list/detail item schemas, for example with `allOf` wrappers. Or document that `account` is present only on list and detail responses. Re-pin the contract afterwards.

### N3 — Low — Concern — Reissue revokes the previous invitation before provisioning succeeds
- **Location:** `issueOwnerInvitation`. tx1 revokes, then `provisionAccount` runs.
- **Finding:** If Auth fails (503), or the new email belongs to an inactive or deleted account or to the Super Admin (409), the previous still-valid owner invitation is already revoked and no new one exists.
- **Recommendation:** Covered by the N1 fix (revoke in tx2 after provisioning). Otherwise, document that a failed reissue cancels the earlier invitation.

### N4 — Low — Suggestion — Compensation failure is silent
- **Location:** `tenant.service.ts`, the `createTenantWithOwner` inner `catch {}`.
- **Finding:** When the compensation itself fails, an owner-less tenant remains and nothing is logged. The previous review asked for a log line. Recovery now exists through reissue, so the impact is low.
- **Recommendation:** Log the tenant id and the compensation error (no email, no token).

### N5 — Low — Concern — Outbox event committed before mail. Audit rows deleted on rollback
- **Location:** `issueOwnerInvitation` tx2 (`enqueueInvitationNotification` before `sendMail`). `createTenantWithOwner` compensation (`TenantAudit.deleteMany`).
- **Finding:**
  - The `tenant.invitation` outbox row stays after the invitation is revoked for a mail failure, or after the tenant is deleted. The notification context check (`routes/notification.route.ts`) allows only `pending`, unexpired invitations of active tenants, so users never see it. The cost is an orphaned outbox row. `createInvitation` enqueues only after the mail succeeds, so the two flows are inconsistent.
  - Deleting `tenant_audit_logs` rows from service code fits `docs/architecture/activity-audit-v1.md` ("rolled-back operations are not success events"; tenant-scoped reads deny missing tenants). It is acceptable, but no trace of the rollback remains anywhere.
- **Recommendation:** Optionally enqueue after the mail, as `createInvitation` does. Keep the audit deletion, and log the rollback (N4).

### N6 — Low — Concern — Unbounded parallel Auth lookups
- **Location:** `services/tenant-service/helpers/auth.helper.ts`, `getAccounts`.
- **Finding:** `Promise.all` over every 100-id batch. An unpaginated `courses/{id}/students` with 10,000 enrollments fires 100 concurrent requests at Auth per page view.
- **Recommendation:** Cap concurrency at around 4–5, or paginate the students list.

### N7 — Low — Concern — Reissue allowed for inactive or suspended tenants
- **Location:** `issueOwnerInvitation` tx1 (`{ _id, deleted: false }` only).
- **Finding:** The invitation is emailed, but `acceptInvitation` requires `status: "active"` and returns 403 until the tenant is reactivated.
- **Recommendation:** Return 409 for non-active tenants, or document the behavior in the operation description.

### N8 — Low — Docs nits
- `tenant.controller.ts`: the JSDoc "Cập nhật thông tin Tenant" ("Update tenant information") now sits above `reissueOwnerInvitation` instead of `tenantEdit`.
- The `acceptInvitation` description in the contract (≈ line 372) still says platform-issued owner invitations come only "from createTenant with ownerEmail". It should mention `owner-invitation/{id}`.

## Test evidence assessment

The extended Onboarding test would fail on these regressions:

- removing tenant deletion (mutation run)
- the old token staying valid after reissue
- non-platform access
- reissue after an owner exists
- `password_reset` TTL changes
- `account: null`

Not covered:

- concurrent reissue (N1)
- Auth failure during reissue (N3)
- audit and outbox cleanup
- the 503 path
- more than 100 ids
- non-active tenants

I did not re-run the suites. The reported results are `test:platform` 16/16, the full `npm test` and typecheck passing, and the gateway test at 6/6.

## Decision: APPROVE WITH CONDITIONS

Conditions:

1. Fix N2 (contract `account` required on write responses), then re-pin the contract blob.
2. Fix N1. Recommended: move check, revoke and create into tx2 after provisioning, which also fixes N3, plus an owner-exists guard in `acceptInvitation` for platform-issued owner invitations. If N1 is deferred, record it as an accepted risk. Then re-pin `tenant.service.ts`, and `membership.service.ts` if the gate requires it.

N4–N8 are optional follow-ups.
