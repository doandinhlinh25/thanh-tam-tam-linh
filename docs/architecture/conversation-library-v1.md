# Owner conversation history utilities

Implementation branch: `feat/duy-tam-conversation-history-tools-20261215`, based
directly on main `1631873`. Initial implementation: `b981666`, published in
[PR #47](https://github.com/doandinhlinh25/thanh-tam-tam-linh/pull/47); not merged.

Contract: [OpenAPI](../../contracts/openapi/conversation-library.v1.yaml) and
[JSON requests](../../contracts/examples/conversation-library.v1.json).

## API

All paths are under `/api/v1/conversation-library`:

| Method/path | Behavior |
|---|---|
| GET root | Literal case-insensitive title search, optional courseId, archived=active/archived/all, pinned=true/false, limit/cursor |
| GET /{conversationId} | Current owner organization metadata and revision |
| PATCH /{conversationId} | Required revision and at least one of title/pinned/archived |
| GET /{conversationId}/export?format=json\|txt | Bounded downloadable snapshot |

The default list excludes archived threads. Pin-first ordering is exposed by the
new API. The legacy list retains its existing creation-time order and response
shape; legacy GET/DELETE continue to work by ID, including archived threads.
Archiving is reversible organization, not deletion or a chat prohibition.
Rename/pin/archive survive a chat write whose entity was loaded before the edit.

Revision is 0 for legacy rows. PATCH atomically increments it; stale revisions
return HTTP 409. Re-read and deliberately retry; do not blindly replay a write.
Titles are trimmed, 1–120 characters, without ASCII control characters. Unknown
body fields, explicit null changes, duplicate/unknown queries and invalid cursors
return 400. Identity, ownership and course scope cannot be changed through PATCH.

## Trust and pagination

The app-owned Tenant client verifies tokenAdmin, selected X-Tenant-Id and active
membership. Course-bound records require current `course:read`; ownership is
mandatory even for an administrator. No-course historical records still require
owner identity and active tenant membership. This does not enable personal chat.
PATCH additionally requires approved exact Origin and Tenant-verified CSRF.
Existing CHAT_SERVICE_TOKEN and TENANT_SERVICE_URL configuration is reused.

Search scans at most limit rows (plus one lookahead), authorizes each distinct
course with concurrency five, and omits denied/deleted courses. Dependency failures
abort the whole response. A short/empty page can still have nextCursor: continue
until null. Cursor advancement uses the last scanned row, never a denied title.
The cursor binds owner, tenant and filter values but is not an authentication
proof; every query independently enforces the trusted owner/tenant/status scope.
Ordering is pinned descending, createdAt descending, ID descending. Missing
legacy flags behave as false. Organization changes between pages may change their
position; pagination is not a multi-request snapshot. Search is title-only.

## Export

Reads parent, messages and citation labels in one short Mongo transaction, then
checks parent existence/revision/update time and current authority again. A
deleted parent returns 404; a changed parent returns 409. A revocation observed
before final authority check blocks output. These checks are not distributed
locks against changes occurring after the last check.

At most 2000 messages, 20 citation labels per message and 4 MiB encoded output.
Oversize returns 413 without partial output. JSON and text contain historical
conversation content and source labels, not citation snippets, source URLs,
evidence text or object storage keys. Export does not fetch current document
content or certify that historical sources remain current. Responses use
Cache-Control no-store, attachment disposition and nosniff.

## Operations and rollout

Keep CONVERSATION_LIBRARY_ENABLED=false until deployment is approved. Use the
existing Chat Mongo replica-set deployment; transactions are required for exports
and chat writes. Apply the additive index with:

```sh
cd services/chat-service
python -m scripts.conversation_library_migrate
```

No legacy data rewrite/backfill or separate metadata collection is needed.
Mongo operations are bounded to 2.5 seconds, initial authority resolution to
4 seconds, the operation to 10 seconds (including authority rechecks). Kong has
20-second read timeout, no retries, exact HTTPS routes and PATCH support. CORS
exposes Content-Disposition and still rejects actor identity headers.
Errors follow the dedicated contract; Tenant failures retain existing
AUTH_DEPENDENCY_* / SESSION_INVALID / tenant-course denial semantics.

Rollback by disabling the flag. Metadata remains additive; previously archived
threads still stay out of the legacy list until restored while the API is enabled.
To fully roll back behavior, restore archives first. Do not delete stored metadata
or indexes as an automatic rollback step.

Frontend is unchanged. A client must explicitly use the new API to access the
new controls; there is no claim that existing demo controls are already connected.
Kong configuration is covered structurally; Docker/Kong E2E and live Tenant
deployment integration remain deployment validation steps.
