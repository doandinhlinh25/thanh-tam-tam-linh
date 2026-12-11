# Actor Delegation — implementation scope

- Status: APPROVED SCOPE by explicit implementation request, 2026-11-29.
- Branch: feat/duy-tam-actor-delegation-20261129; base main8aaceec1c4d4958e69536c622ad78dc58825ad29.
- Apply repository Cook conventions. User explicitly permits choosing signed token or opaque reference.
- Decision: Auth-owned opaque reference; no signing key/JWT_SECRET distributed to Retrieval/Document.
- Main lacks an implemented vector search and has cookie-only logout. Do not import PR17/Linh work or claim otherwise.

## Ordered tasks and acceptance

1. Define contract, credential matrix and errors for issuance/introspection/revocation and Tenant authorization.
2. Auth: mint only from a JWT-verified active actor and session-bound CSRF, through Chat service credential.
   Hash the random reference; store only a trusted minimal JWT claim binding (never the raw JWT/cookie),
   exact tenant/course/chat:ask scope, fixed Retrieval/Document audiences, expiry and revocation.
3. Auth introspection: only Tenant service credential; no Cookie required; check expiry/revocation/scope,
   live Auth identity/authVersion/Super Admin config via existing AuthService.getIdentity.
4. Tenant: recognize Retrieval and Document with separate credentials, derive audience from authenticated
   caller, validate reference through Auth, then call existing CourseService.canAccessCourse(chat:ask).
   No duplicate membership or course-authorization implementation, no positive permission cache.
5. Document: cookie-free Java authorization adapter for vector-search boundary, with strict scope/error
   validation and recheck support. No vector store/search/controller implementation on main.
6. Deliver OpenAPI, JSON examples, runtime matrix, rollout/revocation semantics and handoff.
7. Verify real Auth/Tenant HTTP, separate Mongo databases, real course/assignments/enrollments,
   no-cookie Retrieval/Document calls; tenant/course/actor spoofing, cross-service credentials, expired/
   revoked refs, account/authVersion/status/membership/assignment/enrollment changes and dependency faults.
   Run Node regression/build/typecheck and Document adapter tests. Commit only this implementation.

## Policy boundaries

- New routes are internal only. Chat alone mints/revokes; Tenant alone introspects at Auth.
- New Actor routes require ACTOR_DELEGATION_ENABLED=true; default disabled, leaving legacy runtime unaffected.
- Default TTL60 seconds, operator range5–120, also capped by original JWT expiry. No client TTL/refresh.
- A reference is identity proof bound to one scope, not an authorization snapshot. Retrieval/Document must
  invoke Tenant before search and again before releasing candidates; document READY/version/deleted/personal
  ACL filtering remains the search owner's responsibility. Caller headers/body never supply trusted actorId.
- Reusable only for the same scope/audiences until expiry/revocation; this supports pre/post checks.
- Explicit revoke on Chat completion/cancellation. On main, cookie logout does not revoke any JWT server-side,
  so no claim of immediate logout invalidation. Account/status/authVersion changes invalidate immediately on
  the next check; PR17 session enforcement will be reused by getIdentity when integrated separately.
- No production secrets/env changes, cross-DB joins, rollout/migration, frontend changes or modifications
  to existing member branches. Supply local branch/commit; do not push/PR/merge without a separate request.
