# Actor Delegation v1 — Auth/Tenant/Document/Retrieval

Integrated dependency branch: `feat/duy-tam-actor-session-handoff-20261130`, combines Auth/Session
PR17 head6ac48a1 and Actor Delegation PR18 heade0d0065. Contract version1.0.1; main is not merged/deployed.
Contract: [OpenAPI](../../contracts/openapi/actor-delegation.v1.yaml).
Examples: [JSON](../../contracts/examples/actor-delegation.v1.json).

## Mechanism and trust

Use an Auth-owned opaque reference `ad1_` plus256 random bits, not a JWT signed with shared keys.
Only SHA256(reference) is persisted. A minimal JWT claim binding is copied only after Auth verifies
the original JWT and current identity. The raw JWT/cookie, password and CSRF token are never stored
with the reference. Auth is the only owner of actor identities and delegation records.
An Auth-only domain-separated HMAC binds the stored proof to the current JWT signing configuration;
changing JWT_SECRET invalidates old references as well. No secret/key material is returned downstream.

Issuance is identity proof for one tenantId/courseId/chat:ask tuple, not a permission snapshot.
Chat cannot supply actorId/userId/role/audiences/TTL. Scope selectors are normalized ObjectIds.
Both fixed audiences (retrieval, document) can reuse the proof only in that exact scope until expiry/revoke.
This deliberate reuse permits pre-search and pre-release checks; do not describe it as single-use.

```mermaid
sequenceDiagram
  participant Chat
  participant Auth
  participant Retrieval
  participant Tenant
  participant Document
  Chat->>Auth: Chat credential + original cookie/CSRF + tenant/course/chat:ask
  Auth-->>Chat: short-lived opaque reference
  Chat->>Retrieval: reference + selected tenant/course (transport authenticated separately)
  Retrieval->>Tenant: Retrieval credential + reference + scope (no Cookie)
  Tenant->>Auth: Tenant credential + reference + derived audience (no Cookie)
  Auth-->>Tenant: current verified actor/scope
  Tenant->>Tenant: CourseService.canAccessCourse(chat:ask)
  Tenant-->>Retrieval: allowed actor/scope or stable denial
  Document->>Tenant: Document credential + same reference/scope (no Cookie)
  Tenant-->>Document: current allowed actor/scope or stable denial
  Note over Retrieval,Document: Check before search and again before releasing candidates
  Chat->>Auth: revoke reference on completion/cancellation
```

## Internal endpoints

| Owner | Endpoint | Trusted caller | Browser cookie |
| --- | --- | --- | --- |
| Auth | POST /internal/actor-delegations | Chat | Required only here, with original session CSRF |
| Auth | POST /internal/actor-delegations/introspect | Tenant | None |
| Auth | POST /internal/actor-delegations/revoke | Chat | None |
| Tenant | POST /internal/authorization/actor-delegation | Retrieval or Document | None; no fallback even when a Cookie is sent |

Put service credential in Authorization: Bearer, opaque proof in X-Actor-Delegation.
Never put either in URL/query, public responses, analytics or logs. Never use user-supplied identity
headers as evidence. Introspection never returns email/jti/CSRF hash/authVersion/raw session.
Existing cookie-based upload/Chat authorization APIs retain their contract and middleware.

## Credential and configuration matrix

| Name | Provision to | Purpose |
| --- | --- | --- |
| CHAT_SERVICE_TOKEN | Chat, Auth (also Tenant for existing Chat APIs) | Only Chat mints/revokes at Auth |
| AUTH_TENANT_TOKEN | Tenant, Auth | Tenant introspects Auth; never give to Retrieval/Document |
| RETRIEVAL_SERVICE_TOKEN | Retrieval, Tenant | Retrieval current-check; server derives audience=retrieval |
| DOCUMENT_SERVICE_TOKEN | Document, Tenant | Document current-check; server derives audience=document |
| ACTOR_DELEGATION_ENABLED | Auth, Tenant; Document adapter when used | Explicit true to enable; blank/default false |
| AUTH_ACTOR_DELEGATION_TTL_SECONDS | Auth | Default60; allowed5–120, capped by original JWT expiry |
| AUTH_SERVICE_URL | Tenant | Internal Auth base URL; new client uses timeout3s and refuses redirects |
| DOCUMENT_ACTOR_AUTH_URL | Document | Exact Tenant /internal/authorization/actor-delegation URL |
| DOCUMENT_AUTH_TIMEOUT_MS | Document | Existing config reused for adapter;1–10000ms |

Budget network deadlines deliberately: Tenant-to-Auth is capped at3s; a Document timeout such as5s
leaves room for Auth plus Tenant DB checks. The adapter checks the whole bounded body, refuses
redirects and requires checkedAt within5s clock skew. Keep service clocks synchronized. A long search
must finish and pass its final check before proof expiry; never refresh from an old reference alone.

Use distinct CSPRNG credentials at least32 characters per role. New Tenant route checks that all four
configured credentials are distinct. Auth checks Chat and Tenant credentials differ. Do not provision
JWT_SECRET to Retrieval/Document/Tenant. Only names were added to .env.example; real .env remains untouched.
Use internal HTTPS/service network controls in production and do not publish /internal through browser gateway.
Reference transport between Chat/Retrieval/Document still needs its own service boundary; a reference is
not a substitute for service authentication. This change implements the Auth/Tenant endpoints, not new
Retrieval/Document search endpoints or their ingress configuration.

## Current authorization and revocation

Every Tenant check introspects through Auth, then calls the existing CourseService.canAccessCourse
with verified actorId and chat:ask. Membership/tenant/course active state, assignment/enrollment and
manager policy stay in that service. Platform admin/Super Admin do not bypass its membership policy.
No duplicate membership implementation, cross-service Mongo access or positive permission cache.

Auth explicitly checks reference expiry/revoke, original JWT expiry and live getIdentity (account active,
not deleted, matching email/authVersion, current Super Admin config). Do not wait for TTL cleanup.
The additive actor_delegations collection has unique referenceHash and TTL expiresAt indexes.
Revoke is idempotent and immediately affects subsequent checks; requests already in flight are not a
distributed transaction. Recheck immediately before releasing data and discard results on any error.

**Integrated profile:** AuthService.getIdentity invokes SessionService.verify against current session,
principal and security version on every delegation introspection. Single-session revoke, logout,
logout-all and parent-session expiry deny already minted references with ACTOR_SESSION_INVALID403,
even while their own TTL remains valid and without explicitly revoking their delegation rows.
Membership API revoke keeps the Auth session valid but Tenant returns COURSE_ACCESS_DENIED403.
These scenarios are tested through real Auth/Tenant APIs in the integrated branch, not inferred from
two separate PR results. Main/standalone PR18 still lack this combined profile until separately merged.
Explicit reference revoke on completion/cancellation remains appropriate cleanup. No distributed
transaction is claimed for requests already in flight; always recheck before releasing candidates.

## Document adapter and search-owner responsibilities

`IDelegatedCourseAuthorizationGateway` / `HttpDelegatedCourseAuthorizationGatewayImpl` calls Tenant
with Document's credential and opaque header, no Cookie. It validates actor/scope/action/audience,
expiry and response/error shape, bounds response size/time and never follows redirects with secrets.
It returns AuthorizedActor; call it once before search and once after before returning any candidates.

The vector-search owner must still filter actual document tenant/course, READY/deleted/current index
version, personal-document ownership against returned actorId, and any document-specific visibility ACL.
Course access does not authorize arbitrary document IDs. Main has no vector-search controller/store;
this adapter is implemented support, not proof a search endpoint is already protected or implemented.
V1 does not mint no-course/personal-only delegations. Do not fabricate a default course or reuse a
course reference for personal-only history/search. Combined search must enforce both scope and owner ACL.

## Errors and operational gates

New routes use @saas/common successful/data/error. Caller credential401 is SERVICE_CREDENTIAL_INVALID;
issuance session401 is SESSION_INVALID. Invalid/expired/revoked proof403 is ACTOR_DELEGATION_INVALID;
stale identity403 ACTOR_SESSION_INVALID; changed scope403 ACTOR_DELEGATION_SCOPE_MISMATCH;
current ACL403 COURSE_ACCESS_DENIED. Malformed/unknown fields400 VALIDATION_FAILED.

Tenant-to-Auth credential401 becomes503 AUTH_SERVICE_CREDENTIAL_INVALID, not a browser logout.
Transport/downstream failure503 AUTH_DEPENDENCY_UNAVAILABLE; malformed success503 AUTH_RESPONSE_INVALID.
Disabled/misconfigured feature503 ACTOR_DELEGATION_UNAVAILABLE. All errors are sanitized/no-store.
Document preserves known403 and maps its Tenant credential failure to503 TENANT_SERVICE_CREDENTIAL_INVALID,
network/unavailability to TENANT_DEPENDENCY_UNAVAILABLE, bad protocol to TENANT_RESPONSE_INVALID.
Do not return partial vector results, downgrade to anonymous, reuse old permission or accept a cookie fallback.

Enable only after configuring service matrix, TLS/network policy and current endpoint URLs, verifying
indexes/readiness and running staging integration. Do not enable real-data migrations, production deploy,
key distribution or gateway exposure from this implementation task. To roll back, stop issuance/disable
the flag and revoke outstanding refs; keep the existing Auth/Tenant APIs and data intact.
