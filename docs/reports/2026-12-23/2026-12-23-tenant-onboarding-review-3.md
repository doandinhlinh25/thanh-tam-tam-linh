# Tenant onboarding — Review 3 (follow-up on efc0b84)

- Branch: `feat/tenant-onboarding` (HEAD `efc0b84`), base `origin/main` `96aff71`
- Scope: verify the fixes for N1–N8 from `2026-12-23-tenant-onboarding-review-2.md`
- Method: read the diff (`git show efc0b84`) and the surrounding code. Checked the CI pins and ran the scope check myself. I did not re-run the test suites (out of scope for this review). The worktree was clean before this report was written.

## Summary

All of the review‑2 conditions (N1, N2) are fixed, and so are the optional items N3–N8. The reissue path now provisions the account first. It then bumps the tenant revision, re-checks the tenant, revokes the old invitation and creates the new one, all inside a single MongoDB transaction. `acceptInvitation` (the same `$inc revision` on the tenant document) and `withTenant` / `changeStatus` / delete also write to that document, so they all serialize through write conflicts. Mongoose 9.13.6 `connection.transaction` uses `session.withTransaction`, which retries the callback on `TransientTransactionError`, so the losing transaction re-runs its check against committed state. I found no new Critical, High or Medium issues. Three Low suggestions are listed below.

## Status of review‑2 findings

| ID | Status | Evidence |
| - | - | - |
| N1 concurrent reissue / accept without owner guard | **Resolved** | `tenant.service.ts` `issueOwnerInvitation`: pre-check → `provisionAccount` → one tx: `assertOwnerless(tenantId, session)` (`findOneAndUpdate … $inc revision`, status `active`, no active owner) → `updateMany` revoke → `create`. A concurrent reissue conflicts on the tenant doc and is retried, so the second one revokes the first's invitation and exactly one stays pending. `membership.service.ts:388-391`: a platform-issued `tenant_owner` invitation returns 409 if an active owner exists. That runs inside the accept tx, which also bumps the tenant revision (line 383), so accept and reissue are serialized. If reissue wins, the stale accept fails on the `consumed` pending check (409). If accept wins, the reissue retry sees the owner (409). |
| N2 `account` required on write responses | **Resolved** | Python parse of the contract: `Membership`, `LecturerAssignment` and `Enrollment` have `account` as optional, and no schema requires it. The `Account` description states where it is present or absent. |
| N3 revoke before provisioning | **Resolved** | Provisioning happens before the tx. If Auth fails, nothing has been revoked. The contract says so. |
| N4 silent compensation failure | **Resolved** | `console.error("Tenant create compensation failed", tenantId, error.name)`. It logs no email, token or message text. |
| N5 outbox before mail | **Resolved** | The enqueue runs after `sendMail`, in its own tx, and only if the invitation is still pending and unexpired. In a race, the loser's notification is skipped. |
| N6 unbounded Auth lookups | **Resolved** | Windows of 4 `Promise.all` batches of 100 ids. Result order and validation are unchanged. `Awaited<ReturnType<typeof AuthClient.call>>[]` is valid because the private static is referenced inside the class body. |
| N7 reissue for inactive tenants | **Resolved** | `assertOwnerless` returns 409 when `status !== "active"`, in both the pre-check and the tx. The contract documents it. |
| N8 docs nits | **Resolved** | The JSDoc is back above `tenantEdit`. The accept description mentions `owner-invitation/{id}` and the 409. |

## Contract vs code

- Reissue: "active tenant with no active tenant_owner (409 if it has an owner or is not active; 404 if deleted or unknown) … If Auth fails the previous invitation stays valid" matches the code. 404 comes from `deleted:false`. The 409s come from `assertOwnerless`.
- Accept: the 409 for an existing owner on a platform-issued owner invitation matches the code. The 403 for an inactive tenant is unchanged (`status:"active"` filter).

## CI pins

| Check | Result |
| - | - |
| `git hash-object --no-filters .github/scripts/check-auth-scope.sh` | `2395a96d…` = `auth-features.yml:60` ✔ |
| `tenant.service.ts` stage blob | `10f3c525…` = pin ✔ |
| `routes/admin/tenant.route.ts` stage blob | `b39627d1…` = pin ✔ |
| `tenant-management.v1.yaml` stage blob | `47bd655d…` = pin ✔ |
| `git diff --no-renames --name-only origin/main...HEAD \| bash .github/scripts/check-auth-scope.sh` | exit 0 ✔ (26 files) |

## New test assertions

- **Concurrent reissue → exactly one pending:** meaningful. It counts pending platform owner invitations straight from the DB. The old two-transaction code could leave two, although that depended on timing. With the current code the count is deterministic, so I expect no flakiness. It only asserts `some(200)`; with retries both requests should return 200 (see L3).
- **Inactive → 409:** meaningful, and it runs on a tenant with no owner, so the 409 can only come from the status check.
- **Stale platform invitation accept → 409:** meaningful. The lecturer is not a member of `founderTenant`, and the free plan quota is 50 users, so without the guard the accept would return 200 and create a second owner. The test report also records a mutation run that fails. The test does not assert a reason, though (L3).

## New findings

### L1 — Low — Suggestion — A mail failure on reissue leaves no valid owner invitation
- **Location:** `services/tenant-service/services/tenant.service.ts`, `issueOwnerInvitation`, mail catch block.
- **Finding:** The old invitation is revoked inside the tx. If `sendMail` then fails, the new one is revoked too, so the tenant has no pending owner invitation.
- **Impact:** Small. The admin gets an error and can reissue. The contract only promises that the old invitation survives an Auth failure, which is accurate.
- **Recommendation:** None required. Optionally add "if sending the email fails, no owner invitation remains pending; reissue" to the description.

### L2 — Low — Suggestion — The losing concurrent reissue still emails a revoked token
- **Location:** same function. The mail is sent after the tx commits.
- **Finding:** If A commits and then B commits and revokes A, A's recipient still receives an email whose link returns 403.
- **Impact:** Only a confusing email. Security is unaffected because the token is revoked.
- **Recommendation:** Accept as a known limitation. Optionally check `status: "pending"` just before `sendMail`. That narrows the window but does not close it.

### L3 — Low — Suggestion — Test assertions on 409 do not check the cause
- **Location:** `test/platform.integration.ts` (stale-invitation accept, inactive reissue) and the concurrent `some(200)`.
- **Finding:** These tests only check status codes. A 409 raised for another reason would still pass, for example quota (which has a reasonCode) or a concurrent accept.
- **Recommendation:** Optionally also assert the body message or code. Optionally assert that both concurrent responses are 200.

## Remaining risks

- I did not re-run the suites. Test results (16/16 platform, full `npm test` + typecheck, gateway 6/6, mutation FAIL) come from the test report.
- The serialization relies on MongoDB replica-set transactions and driver retry, which the existing deployment already requires.

## Decision: APPROVE

No Critical, High or Medium findings are unresolved. Review‑2 conditions 1 (N2) and 2 (N1) are met, and the CI pins and scope check are verified. L1–L3 are optional.
