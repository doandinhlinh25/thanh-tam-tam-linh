# Integrated Actor Delegation + Session Management — verification

Branch: feat/duy-tam-actor-session-handoff-20261130.
Inputs verified from GitHub: PR17 and PR18 open/unmerged; main8aaceec. Auth head6ac48a1, Actor heade0d0065.
Implementation references are exact full SHAs in the dependency handoff. No mutation of original PR branches.

## Actual integration

Created an isolated worktree from PR17; applied PR18 with no-commit cherry-pick. Resolved the two expected
text conflicts in package.json and Auth .env.example by keeping Auth and Actor entries. No Auth session
business implementation changes were required: delegation already calls AuthService.getIdentity, now
backed by SessionService.verify from PR17. No Tenant membership/course policy was reimplemented.

Fixture now passes the required synthetic MFA environment. Added one integrated API scenario verifying:

1. Two current sessions mint separate references; revoking one session through DELETE /sessions/:id rejects
   its existing reference for both consumers; another session of the same actor and another actor stay valid.
2. Public logout with session-bound CSRF rejects that session's reference. The revoked session cannot mint anew.
3. Public logout-all reauthentication rejects both earlier sessions' references, while an unrelated actor stays valid.
4. Parent AuthSession expiry rejects its reference even when proof TTL remains valid.
5. A new login after logout-all mints successfully. Real Tenant membership revoke leaves Auth introspection
   allowed but both consumer checks return COURSE_ACCESS_DENIED.
6. Denied proofs remain explicitly unrevoked and unexpired in Auth DB; the test therefore demonstrates live
   parent-session enforcement instead of reference cleanup/TTL accidentally causing the failure.

A small transport correction distinguishes SyntaxError parsing invalid JSON (AUTH_RESPONSE_INVALID503)
from abort/connection errors while reading Auth body (AUTH_DEPENDENCY_UNAVAILABLE503). Delayed-body test
flushes headers and stalls3500ms against the3000ms deadline. No cookie or stale-permission fallback.

## Checks actually run

| Check | Result |
| --- | --- |
| npm ci | Exit0; Auth lockfile unchanged, inherited7 audit advisories remain, no auto-fix |
| npm run build | Exit0 |
| initial integrated Actor suite |7/7 pass after fixture MFA configuration, before added revocation scenario |
| npm test with new scenario/timeout |64/64 pass, no failures/skips/cancels |
| Breakdown | root8 + common4 + HTTP1 + platform11 + Auth32 + Actor8 |
| npm run typecheck and standalone strict tsc for Actor root test | Exit0 |
| JDK21 Maven Document test |27/27 pass, no skip, including10 delegated-gateway tests |

The no-commit cherry-pick reported the two textual conflicts above; this was not a successful clean apply.
They were resolved without discarding either feature's tests/configuration. No production DB/environment,
main/Linh or source PR history was reset/stashed/rewritten. Temp Mongo/SMTP/service workers use synthetic
fixtures; Java tests use local HTTP stubs. These are not a full deployed vector-search or production proof.

## Deliverables and limits

- `docs/handoffs/2026-11-30-actor-session-dependency.md`: canonical consume guide and semantics.
- `contracts/openapi/actor-delegation.v1.yaml`: version1.0.1 integrated session enforcement, same endpoint/body.
- `contracts/examples/actor-delegation.v1.json`: version label and parent-session-invalid example.
- Architecture/Auth README describe this integrated profile; earlier standalone reports remain historical.
- CI retains a scope allowlist, adds integration-branch trigger and Java gateway regression, and uploads
  explicit evidence filenames only. Its result must be verified on the actual published head.
- Main still has no vector-search engine/controller, so owner must integrate pre/post checks and document ACLs.
- No independent human review or production rollout is inferred; existing main and PRs remain unmerged.
