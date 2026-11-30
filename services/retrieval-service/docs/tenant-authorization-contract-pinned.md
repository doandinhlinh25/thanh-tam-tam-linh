# Tenant Actor-Delegation Contract — Pinned Component Profile

Status: **PINNED PROVIDER CONTRACT / LOCAL COMPONENT PROFILE ONLY**. This note records the Tenant contract found at provider commit `e0d00653f7a11e820d85a4a9d411dd69b2914f57`; it does not assert runtime integration or approve deployment configuration.

## Provider contract facts

The source of truth inspected was `contracts/openapi/actor-delegation.v1.yaml` at the pinned provider ref, corroborated by `services/tenant-service/routes/internal/actor-delegation.route.ts`, `services/tenant-service/index.ts`, `services/tenant-service/controllers/internal/actor-delegation.controller.ts`, and `services/tenant-service/services/actor-delegation.service.ts` at the same ref.

- Tenant exposes `POST /internal/authorization/actor-delegation`. The route is mounted beneath `/internal`.
- Retrieval authenticates as a service with `Authorization: Bearer <retrieval credential>` and presents the opaque delegation reference in `X-Actor-Delegation: ad1_...`. The reference is not a bearer credential, URL parameter, or substitute for service authentication.
- The JSON body is exactly `{ "tenantId": "<ObjectId>", "courseId": "<ObjectId>", "action": "chat:ask" }`. It does not accept actor ID, user ID, caller-selected audience, query, or browser identity. Tenant derives audience from the verified service credential.
- Tenant introspects the proof at Auth using Tenant's own service credential, does not forward browser cookies, checks current course authorization, and returns only an allowed actor/scope result. Tenant's provider notes require no positive caching and authorization before search and again before candidate release. Document still owns document lifecycle and document-level ACL filtering.
- ObjectId values match 24 ASCII hexadecimal characters and are canonicalized lowercase at the HTTP boundary. Delegation reference syntax is `^ad1_[A-Za-z0-9_-]{43}$`.
- The successful envelope is `{successful:true,data:...,error:null}`. `data` carries `allowed`, `actorId`, `tenantId`, `courseId`, `action`, `audience`, `expiresAt`, and the current Tenant implementation also emits `checkedAt`.
- Relevant provider failures include 401 `SERVICE_CREDENTIAL_INVALID`; 403 `ACTOR_DELEGATION_INVALID`, `ACTOR_SESSION_INVALID`, `ACTOR_DELEGATION_SCOPE_MISMATCH`, and `COURSE_ACCESS_DENIED`; 503 `ACTOR_DELEGATION_UNAVAILABLE`, `AUTH_SERVICE_CREDENTIAL_INVALID`, `AUTH_DEPENDENCY_UNAVAILABLE`, and `AUTH_RESPONSE_INVALID`. Retrieval must not interpret Tenant's service-credential rejection as end-user logout.

## Component profile implemented by RET-ACTOR-07A

The isolated adapter in `app/clients/tenant_authorization.py` accepts a fixed configured Tenant origin and sends only the exact method, path, JSON body, and allowlisted headers above. The input scope is limited to `chat:ask`; ObjectIds are normalized before serialization. The adapter strictly validates response envelope, allowed state, audience, scope, ID syntax, timestamp ordering/freshness, and known error/status pairings. Unknown fields are rejected by this local profile as a deliberate strictness choice; verify provider compatibility before wiring.

Local safety guardrails, **not provider contract limits or approved SLOs**:

- Maximum response body: 16 KiB.
- Explicit connect/read/write/pool timeouts and total deadline supplied through `TenantAuthorizationConfig`.
- `checkedAt` maximum age and future skew are explicit local configuration values; they require owner review/calibration.
- No retry and no authorization cache.
- Response body is streamed, size bounded, framing checked, and closed on success, error, timeout, or cancellation.
- `httpx` client factory disables ambient proxy settings and redirects, enables TLS verification, sets connection limits, and starts with no default headers. Injected clients must be open, have `trust_env=False`, and have no event hooks. The caller owns/closes that client.
- Error categories are sanitized component failures; they are not yet mapped into a public or Chat-facing API error contract.

## Trust and integration boundary

Service authentication proves the Retrieval caller. The opaque reference proves neither identity by itself nor authorization without Tenant's verification. The adapter returns a `TenantAuthorizationResult`, **not** a verified request context; it does not bind returned `actor_id` to an inbound actor claim. It is not wired into `ActorContextVerifier`, routes, application lifespan, settings, Chat, or Document. No service call was made by component tests.

Before RET-ACTOR-07B/runtime wiring, owners must settle delegation issuance/transport, actor binding and request correlation, public/internal error mapping, configured timeouts/freshness, lifecycle ownership, and the second authorization check before result release. Provider contract/runtime correspondence must be revalidated against the selected immutable provider SHA before integration.
