# Admin and lecturer feedback review

Backend-only follow-up on `feat/duy-tam-feedback-review-20261206`, based on
`8f61a20` (PR #29 and its operations prerequisites). The existing frontend modal
reads student/course/question/answer/source/rating/category; its source code and
demo adapters are unchanged here.

## Endpoints and DTO

| Route | Purpose |
| --- | --- |
| GET /api/v1/tenants/{tenantId}/feedback | Paged, filtered list of explicitly shared feedback |
| GET /api/v1/tenants/{tenantId}/feedback/{feedbackId} | One consented Q/A snapshot, or 404 if unavailable/outside scope |
| GET /api/v1/tenants/{tenantId}/feedback-summary | Counts for the same authorized/filter set, without Q/A items |

These existing routes now have typed response DTOs and a complete review item:

- id, courseId, course label and pseudonymous student label;
- question/answer, bounded to the submitted snapshot (8000/16000 characters);
- `source`: a display string, e.g. `Bài giảng.pdf (tr. 2–4)`, or an explicit
  no-citation label; `sources`: bounded structured citation metadata;
- rating, category (existing reason code or unknown), `reason` and optional
  `comment` explanation;
- createdAt, updatedAt and sharedAt (unknown legacy timestamps remain null).

Structured sources contain only documentId/documentName/citationId/pageFrom/pageTo,
with bounded strings and validated page ranges. Extra fields such as snippets,
private URLs, source storage keys, user IDs and infrastructure metadata are not
passed through. Source labels describe historical evidence, not current download
authorization or proof that the underlying document still exists.

The response keeps `successful/data/error` and existing pagination/filter names.
Lists include total/page/pageSize/totalPages/hasNextPage/hasPreviousPage and
positive/negative/rate metadata. Search filters remain q/student/rating/courseId/
from/to. Detail and list project the same item shape; response models enforce it.
Public and internal summaries aggregate counts without materializing item Q/A.
No moderator assignment/resolution or feedback-edit API is introduced.

## Identity, scope and errors

Browser caller sends the existing tokenAdmin cookie and X-Tenant-Id matching the
path. Chat calls Tenant `/internal/reporting/authorize` with CHAT_SERVICE_TOKEN
and action feedback:read. Browser actor/role/course lists are not accepted as
identity. Tenant uses live Auth identity, active membership and existing
CourseService.canAccessCourse():

- Active tenant_owner/tenant_admin: authorized courses in the selected tenant.
- Active lecturer: currently assigned/readable courses only.
- Student, outsider or platform role without required membership: denied.

Chat validates the authorization envelope, actor, action, role, scope fingerprint,
bounded unique course IDs/labels and optional course selector. It resolves scope
again after data retrieval; a revoked session/permission or changed scope fails
before Q/A is returned. Internal summaries additionally require their reporting
credential and management proof. Existing routes remain no-store.

Explicit SESSION_INVALID/ACCESS_DENIED/RESOURCE_NOT_FOUND propagate as user-facing
401/403/404. Invalid service credentials, malformed/ambiguous upstream output or
transport failures become 503 DEPENDENCY_UNAVAILABLE, not a misleading logout.
Unknown/oversized selectors fail validation; an inaccessible record returns 404
without revealing its tenant or owner.

## Consent and provenance

Only `shareForReview=true` explicitly creates a review snapshot. Omitted choice
preserves the prior opt-in, false withdraws/removes it. Existing private, personal,
mixed and legacy feedback is not automatically made public. Reason/comment is
read only as part of an eligible shared feedback record, not from private chat
history. Withdrawal/deletion excludes it from subsequent reads and counts.

The parent conversation must still be active, course_only and bound to the same
tenant/owner/course. A changed parent course/scope no longer qualifies. Opt-in
must prove official sourceType for every citation and be within the 20-citation
bound. Unknown source provenance or too many citations rejects sharing rather
than silently truncating away private/unknown sources. Existing writer already
stores explicit sourceType; unknown historical sources need owner validation,
not an automatic official-source backfill.

Author labels remain pseudonyms. No full-name/email lookup or cross-service DB
join is added. A management read never returns the surrounding conversation,
owner identity, original source file or additional message context.

## Configuration and verification boundary

Reuse FEEDBACK_REVIEW_ENABLED (default false), CHAT_SERVICE_TOKEN,
TENANT_SERVICE_URL and existing Mongo replica-set/index prerequisites. No new
secret, dependency, index migration or real environment setting is introduced.
Keep gates closed until the deployed contract and privacy checks are reviewed.

OpenAPI: `contracts/openapi/chat.yaml`; examples in
`contracts/examples/dashboard-feedback-document-operations.v1.json`.
Native tests cover real Mongo opt-in/read/withdrawal, FastAPI list/detail DTOs,
source projection, reason/comment, changed scope, personal/history isolation and
strict upstream failure handling. The Node fixture independently runs real
Auth/Tenant HTTP role and assignment revocation checks. Tenant HTTP in the Chat
DTO test uses a labelled MockTransport; it is not full deployed cross-service or
Kong/browser E2E. Frontend still requires a separately authorized API connection.
