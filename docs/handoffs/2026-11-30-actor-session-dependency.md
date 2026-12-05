# Dependency handoff — Actor Delegation + Session Management

Contract owner: Auth for identity/session/proof, Tenant for current course authorization.
Integration branch: `feat/duy-tam-actor-session-handoff-20261130`.
Sources: Auth/Session PR17 `6ac48a11031344d6a64db53345b677ea75325325` plus Actor Delegation PR18
`e0d00653f7a11e820d85a4a9d411dd69b2914f57`, isolated from main8aaceec.
Neither PR was merged into main to produce this handoff. No production rollout is included.

## Dependency contract to consume

- Canonical OpenAPI: [actor-delegation.v1.yaml](../../contracts/openapi/actor-delegation.v1.yaml), version **1.0.1**.
- JSON requests/responses: [actor-delegation.v1.json](../../contracts/examples/actor-delegation.v1.json).
- Architecture/flow: [actor-delegation-v1.md](../architecture/actor-delegation-v1.md).
- Session API: [auth-account.v1.yaml](../../contracts/openapi/auth-account.v1.yaml).

Tenant endpoint: **POST /internal/authorization/actor-delegation**.
Caller sends its own service bearer plus Auth-issued opaque proof, no browser Cookie:

```http
POST /internal/authorization/actor-delegation
Authorization: Bearer ${RETRIEVAL_SERVICE_TOKEN}
X-Actor-Delegation: ${REFERENCE_FROM_AUTH}
Content-Type: application/json

{"tenantId":"507f1f77bcf86cd799439011","courseId":"507f1f77bcf86cd799439012","action":"chat:ask"}
```

Document sends the same request using DOCUMENT_SERVICE_TOKEN, producing audience=document;
Retrieval's credential produces audience=retrieval. Caller cannot supply actorId/userId/role/audience.
Cookies and identity headers cannot replace proof. Success always uses the shared envelope:

```json
{
  "successful": true,
  "data": {
    "allowed": true,
    "actorId": "507f1f77bcf86cd799439013",
    "tenantId": "507f1f77bcf86cd799439011",
    "courseId": "507f1f77bcf86cd799439012",
    "action": "chat:ask",
    "audience": "retrieval",
    "expiresAt": "2030-01-01T00:01:00Z",
    "checkedAt": "2030-01-01T00:00:05Z"
  },
  "error": null
}
```

Example dates/IDs are illustrative. `expiresAt` is proof expiry, **not permission-cache TTL**.
An actor's parent session or membership can become invalid earlier. No positive result may be cached.

## Session and membership revocation guarantee

Auth introspection calls existing AuthService.getIdentity, which now executes SessionService.verify:
active AuthSession/jti, expiry, principal/authVersion, credential binding and current security version.
Tenant then calls existing CourseService.canAccessCourse with trusted actorId and chat:ask. No duplicated
membership policy, shared JWT key or direct cross-service database query is introduced.

| Change completed before the next check | Expected result at Tenant | What remains unaffected |
| --- | --- | --- |
| DELETE own /api/v1/auth/sessions/:id |403 ACTOR_SESSION_INVALID for references bound to that session | Other session of same actor and another actor |
| POST /api/v1/auth/logout with original session CSRF |403 ACTOR_SESSION_INVALID | Other actors |
| POST /api/v1/auth/logout-all after reauthentication |403 ACTOR_SESSION_INVALID for all old sessions' references | Other actors; a fresh login can mint new proof |
| Parent AuthSession expiry |403 ACTOR_SESSION_INVALID even if proof TTL is still valid | Other active sessions |
| PATCH /admin/tenant/:tenantId/members/:memberId/revoke |403 COURSE_ACCESS_DENIED for both audiences | Parent Auth session and Auth proof introspection remain valid |
| Reference explicitly revoked/expired |403 ACTOR_DELEGATION_INVALID | Browser session is not revoked by proof cleanup |

The integrated regression uses actual Auth session APIs and Tenant membership revoke API, proves existing
references are unexpired and not explicitly revoked, and checks both Retrieval and Document without Cookies.
It checks an unrelated actor remains allowed. Historical PR17/PR18 standalone test results do not substitute
for the integrated test. The precise tested commit and CI evidence are supplied with this handoff.

Validation order matters: if the reference itself is expired/revoked, ACTOR_DELEGATION_INVALID takes
precedence. ACTOR_SESSION_INVALID describes a still-valid proof whose parent session/identity is invalid.
COURSE_ACCESS_DENIED applies only after proof/session verification succeeds. Do not infer membership
state from a request that failed an earlier proof or service-credential check.

This is a next-check-after-commit guarantee, not a distributed transaction for requests already in flight.
Search owners must check before search and again immediately before releasing candidates; deny/discard
on any failed check. Do not claim session revocation forcibly cancels already-returned data.

## Service configuration — names only, never secret values

| Service | Configuration |
| --- | --- |
| Auth | Own Mongo replica set/Atlas URI; JWT_SECRET; AUTH_MFA_ENCRYPTION_KEY, AUTH_MFA_KEY_ID, AUTH_MFA_ISSUER; CHAT_SERVICE_TOKEN and AUTH_TENANT_TOKEN; ACTOR_DELEGATION_ENABLED=true; optional AUTH_ACTOR_DELEGATION_TTL_SECONDS |
| Tenant | Own Mongo URI; AUTH_SERVICE_URL; AUTH_TENANT_TOKEN; CHAT_SERVICE_TOKEN; DOCUMENT_SERVICE_TOKEN; RETRIEVAL_SERVICE_TOKEN; ACTOR_DELEGATION_ENABLED=true |
| Retrieval | Tenant base URL (caller config e.g. TENANT_SERVICE_URL); RETRIEVAL_SERVICE_TOKEN; ephemeral reference supplied by Chat. No JWT_SECRET/AUTH_TENANT_TOKEN/Cookie |
| Document | ACTOR_DELEGATION_ENABLED=true; DOCUMENT_ACTOR_AUTH_URL points to exact Tenant endpoint; DOCUMENT_SERVICE_TOKEN; DOCUMENT_AUTH_TIMEOUT_MS (recommend5000) |
| Chat | AUTH_SERVICE_URL; CHAT_SERVICE_TOKEN; original browser JWT/CSRF only on minting hop. If login returns202, complete MFA before minting |

At least32-character CSPRNG credentials, distinct for the four service roles. Auth validates its Chat/Tenant
pair differs; Tenant validates all four differ. Shared pair values must match across only their intended
participants. JWT_SECRET stays only in Auth. MFA encryption key is32 bytes base64 with stable key ID/issuer,
managed outside Git. No actual secret/env changes occur in this handoff.

Auth mint: POST /internal/actor-delegations using Chat bearer + original tokenAdmin/CSRF.
Auth introspect: POST /internal/actor-delegations/introspect using Tenant bearer + reference/scope/audience.
Auth revoke: POST /internal/actor-delegations/revoke using Chat bearer + reference, no Cookie.
Default proof lifetime60s, operator range5–120s, capped by original JWT expiry; no refresh from stale proof.
Explicit revoke on completion/cancellation remains cleanup even with server-side session enforcement.

## Error and timeout semantics

| HTTP | error.errorCode | Consumer behavior |
| --- | --- | --- |
|400 | VALIDATION_FAILED | Fix header/body/scope. Do not substitute actor IDs or cookies |
|401 | SERVICE_CREDENTIAL_INVALID | Caller service credential rejected. Fix configuration, never prompt browser logout solely for this |
|401 (Auth mint only) | SESSION_INVALID | Original browser session missing/revoked; authenticate and mint a new proof |
|403 | ACTOR_SESSION_INVALID | Existing proof's parent identity/session invalid. Discard proof/results; only a currently verified session can mint anew |
|403 | ACTOR_DELEGATION_INVALID / ACTOR_DELEGATION_SCOPE_MISMATCH | Expired/revoked/unknown proof or wrong bound scope; do not widen/reuse for another scope |
|403 | COURSE_ACCESS_DENIED | Current tenant/course membership/assignment/enrollment denied. Re-login alone does not grant permission |
|503 | AUTH_SERVICE_CREDENTIAL_INVALID | Tenant-to-Auth service401 mapped to dependency error, not user session401 |
|503 | AUTH_DEPENDENCY_UNAVAILABLE | Auth transport/header/body deadline or connection failure; fail closed |
|503 | AUTH_RESPONSE_INVALID | Malformed JSON or success context inconsistent with exact requested scope/audience; fail closed |
|503 | ACTOR_DELEGATION_UNAVAILABLE | Feature disabled/missing/duplicate credential configuration |
|500 | INTERNAL_ERROR | Sanitized internal failure; no fallback or partial results |

Tenant-to-Auth deadline is3000ms via AbortSignal, including response body. A body timeout is classified
AUTH_DEPENDENCY_UNAVAILABLE, distinct from invalid JSON. Document adapter allows1–10000ms, recommend5000
to budget the inner Auth check plus Tenant DB time; it bounds the complete exchange/body16KiB, refuses
redirects and requires checkedAt within5s clock skew. Synchronize service clocks. Retrieval should apply
its own outer deadline with room for the inner check. There is no permission cache, cookie fallback or
automatic retry that can turn a denial/error into authorization. Transient retries require still-valid
proof and the identical scope; an expired/revoked session cannot be refreshed by replaying the reference.

Document adapter maps Tenant401 to503 TENANT_SERVICE_CREDENTIAL_INVALID, malformed/scope-inconsistent
success to503 TENANT_RESPONSE_INVALID, network/timeouts to503 TENANT_DEPENDENCY_UNAVAILABLE, and preserves
known403 codes. All new failures are shared successful=false/data=null/error envelopes and no-store.

## Acceptance boundaries

This handoff is the integrated Auth/Tenant authorization dependency, plus a Document HTTP adapter.
Main still has no vector search controller/store: search owner must integrate the adapter and actual
document READY/deleted/version/personal-owner ACLs. No-course/personal-only delegation is not supported
in v1; courseId is required. Do not fabricate a default course.

No production migration/deployment or main/Linh/PR-head merge is performed. Existing real environment
values and frontend remain unchanged. Server session rollout requires staging/index readiness,
MFA secret provisioning/client202 support, backup/approved migration and re-login for legacy JWTs.

## Verification evidence

Local integrated checks: `npm test` **64/64 passed**, no skip (root8/common4/http1/platform11/Auth32/Actor8);
`npm run typecheck` and strict tsc for the Actor integration file passed. JDK21 Document `mvn test`
**27/27 passed**, no skip, including10 delegated-gateway tests. Actor test7 exercises actual single-session
revoke/logout/logout-all/membership revoke APIs and earlier parent-session expiry without revoking the proofs.
Actor test6 checks3s delayed Auth-body timeout maps to503 AUTH_DEPENDENCY_UNAVAILABLE.

The CI workflow records the exact checkout in its artifact, runs the same full Node suite/typecheck
and Java gateway regression, and restricts changes to Auth/Actor dependency files. Artifact includes only
head/summary/test/typecheck/Document logs, not .env, fixture cookies or DB data. Remote CI result is supplied
alongside the published branch rather than inferred from workflow presence. Existing dependency audit
advisories remain documented in the Auth split report; a green functional run is not a security approval.
