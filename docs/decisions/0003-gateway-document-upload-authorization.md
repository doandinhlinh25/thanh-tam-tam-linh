# 0003 — Gateway authorization for course document upload

- Status: ACCEPTED, Leader approval 2026-12-16.
- Scope: POST /api/v1/courses/{courseId}/documents and its CORS preflight.
- ADR 0002 remains unchanged for its four read operations.

Tenant owns current membership, course ownership, lifecycle and document upload permission.
The Gateway uses a dedicated GATEWAY_TENANT_TOKEN to call only
POST /internal/authorization/gateway-document-upload. Tenant verifies the session
with Auth, checks the exact allowed Origin and session CSRF token, resolves the course's
tenant and checks document:upload through the existing course authorization service.
The Document credential and its existing endpoint remain separate. Document verifies
authorization again before accepting the upload.

The Kong plugin generates a request ID, checks the normalized route against the raw
path, and sends only the course, action and request ID to Tenant with the original
session and CSRF proof. It validates the returned scope and verified facts and sends
them directly to OPA in the request body. No client header supplies authorization facts.
OPA evaluates the request method, path, IDs, action and verification flags. Missing
facts, invalid decisions and dependency failures deny forwarding. Identity headers
are removed before forwarding. No decision is cached.

The Gateway checks the exact Origin against its configured allowlist and delegates
session-bound CSRF verification to Tenant. OPTIONS only returns CORS metadata for an
allowed origin and POST. It cannot authorize an upload.

Configure GATEWAY_TENANT_TOKEN only on Tenant and in the Gateway's secret configuration.
GATEWAY_UPLOAD_CONFIG is base64 of a JSON object containing `token` and an `origins`
array of exact origins. Base64 is an encoding, so protect the value as a secret.
The token must be random, at least 32 characters and distinct from other service
credentials. Configure Tenant ALLOWED_ORIGINS to the same approved origins.
Do not put credentials in Git or logs. Keep OPA and upstream services on private
networks with no public ports. The existing deployment must enforce network access
to Document and OPA independently.
