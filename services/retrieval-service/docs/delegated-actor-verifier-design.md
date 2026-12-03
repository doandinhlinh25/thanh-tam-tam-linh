# RET-ACTOR-07B — Delegated Actor Context Verifier Design

## Status and boundary

This document describes an isolated, proof-aware component added for RET-ACTOR-07B. It is **not wired** into FastAPI routes, application settings/lifespan, the existing `ActorContextVerifier` protocol, retrieval orchestration, or any public API. Passing component tests does not make actor delegation or Retrieval runtime production-ready.

- Component implementation: `app/core/delegated_actor_context.py`, `app/core/actor_delegation_headers.py`, `app/core/tenant_actor_verifier.py`.
- Existing Tenant adapter reused by dependency injection: `app/clients/tenant_authorization.py` (RET-ACTOR-07A); no change in this task.
- Production actor delegation: **BLOCKED**.
- Document provider contract: **BLOCKED**.
- Retrieval runtime: **BLOCKED**; target deployment gate: **OPEN**.

## Trust model

`RequestedActorContext` is a canonical, immutable snapshot of request claims. Its tenant, course, and actor identifiers remain untrusted claims; constructing this value does not authorize them. `DelegationTransportContext` carries an opaque proof separately and redacts its representation. `extract_actor_delegation` consumes raw ASGI header tuples so duplicate `X-Actor-Delegation` fields cannot be silently collapsed: missing, malformed, or duplicate proof values fail with sanitized typed errors.

`TenantActorContextVerifier` calls an injected `TenantAuthorizationGateway` on every verification, without positive caching. It constructs the scope from the requested tenant/course/action, passes the opaque proof and an absolute monotonic deadline, and relies on the authority response for the authorized actor. It validates response type, canonical actor/tenant/course identifiers, fixed action and audience, timestamps, expiry, freshness, and request-actor binding before producing a new immutable `DelegatedVerifiedActorContext`.

The result is a request-local component value, **not** a cryptographic capability or permission to bypass future authorization checks. This component does not establish service authentication at an HTTP boundary and does not resolve how a production route obtains a trusted delegation proof.

## Failure behavior

- Missing/invalid/ambiguous proof, invalid request claims, invalid deadlines, actor mismatch, stale/expired/invalid authority, gateway denial/unavailability/timeout, and unexpected failures map to fixed `VerificationFailure` values and safe messages.
- External `asyncio.CancelledError` propagates. A local absolute deadline bounds the gateway call and is rechecked after it returns.
- Plain JSON claims alone never produce a verified context; the verifier requires a separate opaque proof and an authority gateway result.
- No route, Document client, retrieval candidate, evidence, or fake authorization success is added.

## Validation profile and limitations

Freshness limits are explicit injected policy values. They are component policy inputs, not Tenant/Auth SLAs. The verifier validates authority timestamps using injected UTC and monotonic clocks for deterministic tests. It retains no request-specific mutable state, positive cache, database, or network client lifecycle ownership.

Tests exercise the actual RET-ACTOR-07A adapter against in-process HTTPX mock transports, plus unit tests with isolated gateways. These are component and mock-based tests, not live Tenant/Auth calls, deployment verification, or runtime E2E.

## Follow-up before runtime wiring

1. Agree on trusted proof issuance/transport and binding to Chat-authenticated actor/request; define expiry, replay, revocation, and audience semantics with Chat/Auth/Tenant owners.
2. Pin and reconcile the Tenant authorization provider contract and deployed version.
3. Define where the verified component result is consumed and whether authorization must be rechecked before releasing Document candidates.
4. Keep Document ACL/lifecycle enforcement authoritative; settle the Document provider contract independently.
5. Add route-level wiring only in a separately approved task, retaining the current production fail-closed default until dependencies are confirmed.
