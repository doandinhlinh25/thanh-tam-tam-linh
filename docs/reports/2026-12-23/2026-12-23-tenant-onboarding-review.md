# Review: Đưa người dùng vào tổ chức (mục 1.3–1.5)

- Task ID: `2026-12-23-tenant-onboarding`
- Reviewer: independent agent (read-only), 2026-12-23
- Inputs: plan `docs/plans/2026-12-23/tenant-onboarding.md`, test report `docs/reports/2026-12-23/2026-12-23-tenant-onboarding-test.md`, handoff `docs/handoffs/2026-12-23-tenant-onboarding.md`, `git diff origin/main...HEAD` (commits `18d2739`, `7219060` merge, `6afb79a`). The reviewer read the diff and the surrounding code directly.
- Not run (per instructions): npm install, test suites, Docker. The reviewer did run the CI pin checks and the scope check.

## Summary

The change does what the plan says. Auth gets `lookup-many`, on the same `AUTH_TENANT_TOKEN`-protected internal router as the existing `lookup`. Tenant adds the display account to the three lists and hides lecturer emails from students. The invitation mail is clearer. `createTenant` accepts `ownerEmail`, and accepting the platform-issued owner invitation is the only bypass of the inviter check. No Critical or High defects were found. The main gaps:

- The compensation path (a hard delete) has no test.
- There is no way to recover an owner-less tenant whose owner invitation expired or got lost. Because tenant codes stay unique even after a soft delete, the plan's "recreate it" fallback costs the code.
- A few contract and docs inaccuracies.

## Verified checks

| Check | Result |
| - | - |
| `git hash-object --no-filters .github/scripts/check-auth-scope.sh` | `ccefc3ef84371267115572cf155abccf389e8c55`, equals the workflow pin (`auth-features.yml:60`) |
| Pinned blobs vs `git ls-files --stage` | `tenant.service.ts` `8a7e8d08…` ✔, `tenant-management.v1.yaml` `ba10c0eb…` ✔ |
| `git diff --no-renames --name-only origin/main...HEAD \| bash .github/scripts/check-auth-scope.sh` | exit 0 |
| `apps/web` in this branch's own commits (`--no-merges`) and in `origin/main...HEAD` | none |
| Merge `7219060` resolution of `check-auth-scope.sh` | vs main: only the onboarding block was added and the contract pin replaced; nothing from #98 was dropped |
| Circular import `tenant.service` ↔ `membership.service` | none. `membership.service` does not import `tenant.service` (it dynamically imports only the Tenant model) |
| `git status` | clean apart from this report |

## Findings (by severity)

### M1 — Concern — No recovery for an owner-less tenant; "recreate" loses the code
- **Location:** `services/tenant-service/services/tenant.service.ts:108-160`; `models/tenant.model.ts:38-41` (`code` `unique: true`); `deleteTenant` (soft delete, `:292`)
- **Finding:** The platform-issued owner invitation is the only way an owner-email tenant ever gets a member. Nobody can resend or revoke it: `resendInvitation`/`revokeInvitation` need an active membership, and `createInvitation` rejects `tenant_owner`. When it expires (7 days, `INVITATION_SECONDS`) or the mail is lost, the tenant stays owner-less for good. The plan's fallback is for the platform admin to recreate the tenant. But a soft-deleted tenant still holds its globally unique `code`, so the new tenant needs a different code.
- **Impact:** This is an operational dead end for a real, expected case. A reused code fails, probably as a raw duplicate-key error.
- **Recommendation:** Before release, either (a) add a small platform-admin "reissue owner invitation" path, which revokes the pending platform invitation and issues a new one, or (b) accept the risk explicitly and document it in the contract/handoff ("an expired owner invitation requires delete + create with a new code").

### M2 — Confirmed gap — Compensation path is untested and fragile
- **Location:** `tenant.service.ts` `createTenantWithOwner`, the catch block after `sendMail`
- **Finding:** This is the only code that hard-deletes a Tenant, and no test covers it (the test report admits this). Also:
  - If `TenantInvitation.updateOne` or `Tenant.deleteOne` throws, that error replaces the original mail error, and a tenant with an unsent pending invitation is left behind.
  - The `tenant:create` audit row in `TenantAudit` stays, pointing at a tenant that no longer exists, and nothing records the rollback.
  - The revoked invitation row also stays with a dangling `tenantId`.
- **Impact:** A regression (for example, losing the membership guard) would go unnoticed, and failure modes are hidden.
- **Recommendation:** Add an integration test that makes `sendMail` fail (for example, a bad SMTP port, or stubbing `sendMail`). It should assert: response 500, no Tenant document, the invitation `revoked`, and that a retry with the same code succeeds. Wrap the compensation in its own try/catch so the original error is rethrown, and log a failed compensation. Optionally record a `tenant:create:rolled-back` activity or delete the audit row as well.

### L1 — Concern — Account is provisioned (and set-password mail sent) before the tenant write is known to succeed
- **Location:** `tenant.service.ts` (`AuthClient.provisionAccount(ownerEmail)` runs before the transaction)
- **Finding:** A duplicate `code`, a quota rejection or a transaction failure happens after Auth has created the `initial` account and emailed a set-password link. A retry sends a second link, which voids the first.
- **Impact:** An outside person gets confusing email, and an account is created for a tenant that does not exist.
- **Recommendation:** Pre-check code uniqueness, or create the tenant and invitation first and then provision, compensating on Auth failure (the order `createInvitation` already uses). At minimum, map the code duplicate-key error to a 409 before provisioning.

### L2 — Concern — ownerEmail path skips notification outbox binding
- **Location:** `tenant.service.ts` (sets `recipientUserId` always, never calls `enqueueInvitationNotification`) vs `membership.service.ts:322-330`
- **Finding:** `createInvitation` binds `recipientUserId` and enqueues an in-app `tenant.invitation` event when `NOTIFICATION_EVENTS_ENABLED=true`. The owner-email path does neither consistently: it binds the recipient unconditionally but enqueues nothing.
- **Impact:** An existing account named as owner gets no in-app notification. The behavior also differs from the flag-gated path.
- **Recommendation:** Mirror the flag-gated binding and enqueue after the mail succeeds, or document why it is skipped.

### L3 — Docs inaccuracy — `SET_PASSWORD_TOKEN_SECONDS` also applies to admin-created accounts
- **Location:** `services/auth-service/README.md` (new section), `.env.example`; caller `services/auth-service/services/account.service.ts:154`
- **Finding:** The README and `.env.example` say the 24-hour window is for accounts provisioned by invitations. `AccountService.createAccount` also uses `set_password`, so admin-created accounts get 24 hours too, up from 30 minutes.
- **Recommendation:** Say "all set-password tokens (invitation-provisioned and admin-created accounts)". Invalid values (`0`, `abc`, fractions) fail with a 500, consistent with `ACTION_TOKEN_SECONDS`. Note that the failure comes after Auth has already upserted the `initial` account, which is acceptable for a misconfiguration.

### L4 — Concern — Availability and latency coupling to Auth on read paths
- **Location:** `helpers/auth.helper.ts` `getAccounts` (sequential batches, 5 s timeout each); `course.service.ts` `getCourseStudents` (unpaginated) and `getCourseDetail`
- **Finding:** `members/list`, `courses/detail` (including for students) and `students` now return 503 when Auth is down. Before this change they worked. The plan chose this and the contract documents it. A course with N students makes ⌈N/100⌉ sequential Auth calls, so 1,000 students is 10 round trips with a worst case near 50 s. One Auth row that fails the schema (for example, a legacy email that Joi's TLD check rejects) fails the whole list with a 503.
- **Recommendation:** Accept for now. Consider `Promise.all` over the batches, and a test asserting 503 when Auth is unreachable.

### L5 — Contract nits
- **Location:** `contracts/openapi/tenant-management.v1.yaml`
- **Finding:**
  - `account` is always present in responses but is not listed in `required` for `Membership`/`Enrollment`/`LecturerAssignment`.
  - `ownerInvitation` uses `InvitationCreated`, but the code returns `{id, email, role, expiresAt}` without the `tenantId` that `createInvitation` returns. This is valid, since `tenantId` is not required, but it is inconsistent.
  - The `Account` schema (`nullable`, `required: [fullName]`, `additionalProperties: false`) matches the code ✔.
  - The `ownerEmail` description and the accept-invitation description match the code ✔.
- **Recommendation:** Add `tenantId` to the `ownerInvitation` summary, or document its absence. Optionally note that `account` is always present.

### L6 — Test value gaps
- **Location:** `test/platform.integration.ts` ("Onboarding" test)
- **Finding:** The test is good and self-contained. The mutation evidence in the test report is credible for the set-password TTL, the platform-issued accept and student email hiding. Not covered:
  - the compensation path (M2);
  - `account: null` for an unknown or deleted account;
  - 503 when Auth is down;
  - batching above 100;
  - `password_reset` staying at `ACTION_TOKEN_SECONDS` (AC5 claims this, but only `set_password` is asserted);
  - a tenant admin or member trying to accept, resend or revoke the platform-issued invitation.

  The `internal.integration.test.ts` stub of `getAccounts` is appropriate.
- **Recommendation:** Add at least the compensation test and the `password_reset` TTL assertion.

### L7 — Suggestion — Invitation mail could mention recovery after 24 hours
- **Location:** `membership.service.ts` `invitationMail`
- **Finding:** The set-password link now expires in 24 hours, while the invitation lasts 7 days. `forgotPassword` does work for `initial` accounts (`auth.service.ts:189-199`), but the mail does not say so.
- **Recommendation:** Add one line, roughly: "if the set-password link has expired, use 'Forgot password' with this email."

## Security and privacy review (no defects found)

- **lookup-many** sits on the same router as `/account/lookup`, behind `verifyService("AUTH_TENANT_TOKEN")` (`internal.route.ts:7`). It is mounted at `/internal` (`app.ts:56`) and not published through Kong. Input is bounded (1–100, unique, hex24). It returns only `id, email, fullName, status`. The test covers 401 with a wrong token, 400 for 0, 101 or duplicate ids, and that `password`/`authVersion` are absent.
- **Who sees emails:**
  - `members/list`: owner and admin only (`withTenant` roles).
  - `students`: owner, admin and assigned lecturers.
  - `courses/detail`: managers and lecturers see lecturer emails; students see `fullName` only.
  - The viewer role is read from the active membership. A `null` viewer cannot reach this code, because `canAccessCourse` requires a membership.
- **platformIssued forgery:** only `createTenantWithOwner` (platform_admin route, test asserts 403 for others) writes `platformIssued: true`. `createInvitation` refuses `tenant_owner` and never sets the flag. No body is spread into `TenantInvitation`.
- **Accepting after the tenant gained an owner:** an owner-less tenant has no members, so no path adds an owner other than this invitation. Accept still checks the verified email, the pending/expiry state, an active tenant, an atomic consume and quota. Multiple owners are already allowed by the model, so this is not a new risk.
- **Quota:** the pending owner invitation counts as one pending seat, the same as an owner membership would. On accept, the invitation is consumed before counting, so `maxUsers=1` works.
- **Case sensitivity:** Auth lowercases ids, and Tenant lowercases map keys and lookups. The Super Admin id is normalized to lowercase by its config ✔.
- **Transaction retries:** `issued.invitation` is reassigned on each attempt. `tenant.name` comes from the committed document. `inviteToken` stays stable across attempts ✔.

## Acceptance criteria

| AC | Status | Basis |
| - | - | - |
| AC1 members/list account | Met | code + test |
| AC2 students/lecturers account; student sees fullName only | Met | code + test |
| AC3 lookup-many token, bounds, unknown ids skipped, no credentials | Met | code + test |
| AC4 invitation mail content | Met | code + test (SMTP decode) |
| AC5 set_password 24h; password_reset 30 min | Partly verified | code correct; only set_password is asserted (L6) |
| AC6 ownerEmail flow, xor 400 | Met (happy path); compensation untested (M2) | code + test |
| AC7 contract/Kong/Express | Not re-run by reviewer; contract pin and scope verified | test report |
| AC8 no regression | Not re-run by reviewer | test report (`npm test` all pass) |

## Remaining risks
- An owner-less tenant can get stuck (M1).
- The compensation path is unexercised (M2).
- List endpoints now depend on Auth being available (L4).

## Decision: APPROVE WITH CONDITIONS

Conditions:
1. **M2:** add an automated test for the mail-failure compensation, and make the compensation preserve the original error.
2. **M1:** either add a platform-admin reissue path, or record the accepted risk ("delete and recreate with a new code") in the contract or handoff.
3. **L3:** fix the README/`.env.example` scope of `SET_PASSWORD_TOKEN_SECONDS`.

The other findings (L1, L2, L4–L7) are recommended but not blocking.
