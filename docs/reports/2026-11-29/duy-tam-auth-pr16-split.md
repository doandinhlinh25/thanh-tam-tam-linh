# PR #16 Auth-only split — 2026-11-29

## Scope and provenance

- Original PR #16 remains based on Linh history: head f01557a,127 changed files against main8aaceec.
- New branch `feat/duy-tam-auth-only-main-20261129` starts directly from main `8aaceec1c4d4958e69536c622ad78dc58825ad29`.
- Six Auth features come from f01557a. Only Auth source/config/contract/docs, its dependency lock and backend tests are copied.
- Explicit Auth-only prerequisite from the earlier Auth fix: internal SESSION_INVALID/SERVICE_CREDENTIAL_INVALID reason codes,
  validation-before-rate bypass protection, and the existing eight Auth security regression tests. These are called out for review.
- No Document/Chat/Tenant/shared/frontend/gateway source or Linh commits are merged/cherry-picked. The original branches remain intact.
- The copied old Auth plan/Cook reports describe the original Linh-based implementation. Their60-test result is historical,
  not evidence for this new main-based head. Fresh results and CI must be recorded for the new head.

## Integration adjustment

The Auth logout-all test previously depended on `/internal/authorization/context`, which belongs to separate Tenant work
not present on main. It now checks the same invalidated cookie through main's existing `/internal/authorization/course`
with the Document service credential and verifies the explicit reason code directly at Auth introspection.
Tenant code is not modified. Root platform tests only add synthetic MFA config and the three intentionally changed
server-side logout expectations from the original Auth feature commit. No unrelated Chat tests are imported.

## CI and review gates

`.github/workflows/auth-features.yml` runs npm ci, full npm test (including build), then typecheck on the exact checked-out head.
No frontend, Document migration or deployment job is present. Results must be read from the run, not inferred from a YAML file.
Independent review of Auth and its main Tenant integration is required after fresh results; author self-check is not approval.
The owner can then review/merge the new Auth-only PR; PR #16 must not be merged as the127-file change.

## Rollout plan — not production authorization

1. Operator supplies `AUTH_MFA_ENCRYPTION_KEY` (32 random bytes encoded base64), `AUTH_MFA_KEY_ID` and `AUTH_MFA_ISSUER`
   through the deployment secret manager/environment outside Git, with backup/recovery and restricted access.
   Never put actual values in a PR, workflow, report, .env.example or screenshot. Existing MFA ciphertext must remain decryptable;
   do not rotate/delete the old key without a separately approved key migration/recovery plan.
2. Client readiness gate: login HTTP202 means an MFA challenge is pending, not an authenticated session. Do not navigate to an
   authenticated view or expect tokenAdmin until the challenge completes successfully. Use the returned challenge contract,
   limits/expiry, and fresh cookie/CSRF after MFA, password changes or session rotation. No client source is changed by this split.
3. JWT compatibility: tokens minted before session records existed are deliberately rejected. Announce forced re-login and
   maintenance behavior; do not manufacture session rows for unverified historical JWTs. Test normal and env Super Admin login.
4. Migration gate: verified backup/restore, approved maintenance/cutover plan, compatible replica set/Atlas, configured keys,
   successful head CI, and independent Auth/integration review. Run the migration help/dry-run on staging first; inspect expected
   collections/indexes/duplicate-data conflicts, then explicitly approve apply. No production migration runs in CI or this task.
   The script initializes required indexes and audit retention backfill; never disable MFA/session enforcement to hide errors.
5. Staging validation: email delivery/resend/token expiry, logout-all through main Tenant introspection,202/challenge/recovery,
   enrollment/disable/rotation, active membership boundaries and redacted audit logs. Production approval remains required.
6. Rollback after enrollment must retain MFA/session enforcement and key access. Do not deploy a pre-MFA binary as a shortcut.
   Disable a rollout/revert the affected compatible change under approval; preserve security records, consumed proofs and backup.

## Current evidence

Fresh local/CI results and review status are appended after execution. No production deploy or real-data migration is authorized.

- Fresh local `npm test`: exit0,56/56 passed (root8/common4/http1/main-platform11/Auth32), no skips/cancels.
- `npm run typecheck`: exit0. Build is included in the passing root test command.
- `git diff --check`: exit0; no changes in Tenant/Document/Chat/shared/frontend/infrastructure paths.
- `npm audit` is NOT green:7 advisories (4 high,3 moderate) in body-parser, follow-redirects, joi, minimatch,
  nodemailer, nodemon and qs. These versions are inherited from the existing lockfile; the feature diff only adds
  OTPAuth and its hash dependency. No audit fix/major dependency upgrade was applied. Reviewer must assess these
  inherited risks separately; passing functional CI is not a security approval or production authorization.
