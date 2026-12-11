# Search, filtering and pagination

Backend-only follow-up to the dashboard/feedback/document implementation in PR
#27. Branch: `feat/duy-tam-search-filter-pagination-20261206`, base `7a1b382`.
Frontend remains unchanged; its demo filtering is not switched to these APIs.

## Document search

`GET /api/v1/tenants/{tenantId}/documents` searches all currently readable courses
inside the selected tenant. `courseId` optionally narrows to one course. Existing
`GET /api/v1/courses/{courseId}/documents` remains available for a single course.

| Query | Meaning |
| --- | --- |
| courseId | Optional course filter on the tenant route; validated by Tenant, not trusted as permission |
| q | Literal, case-insensitive file-name search; trim surrounding spaces, max 100 characters |
| status | pending, processing, completed or failed; pending includes UPLOADED/QUEUED/RETRY_PENDING |
| page | Integer 1–10000; default 1 |
| pageSize | Integer 1–100; default 20 |

Requires the session cookie and `X-Tenant-Id` matching the path. Tenant resolves
current membership/enrollment/lecturer assignments using the existing course
authorization. Only that course set is passed to the Document query; forbidden
course selection returns 404. The final scope is checked again before response.
An empty authorized course set returns an empty list, not every tenant document.

One Mongo aggregate applies tenant/course/search/status filters, stable
`createdAt DESC, _id DESC` ordering and bounded pagination. Count and items come
from the same aggregate. It does not query all documents into application memory.
Original storage keys and worker credentials are excluded from read DTOs.

## Feedback search

Existing `GET /api/v1/tenants/{tenantId}/feedback` and `/feedback-summary` accept:

| Query | Meaning |
| --- | --- |
| q | Literal search over question, consented student pseudonym or authorized course label/code |
| student | Additional literal filter over the consented student pseudonym, max 100 characters |
| rating | positive or negative |
| courseId | Optional authorized course filter |
| from / to | Explicit timezone required, inclusive from and exclusive to |
| page / pageSize | Same bounds/defaults as document search |

All provided filters combine. `student` is a displayed pseudonym search, not a
lookup of real names/email or access to Auth's database. Existing explicit consent
and current admin/assigned-lecturer permissions still apply; private, personal,
mixed and legacy unshared feedback never becomes searchable. Summary uses the
same filters/scope as list, independent of the selected page. Invalid timezone
combinations, ratings, dates or page bounds return validation errors.

## Pagination contract

Both list APIs return `items`, `total`, `page`, `pageSize`, `totalPages`,
`hasNextPage` and `hasPreviousPage` inside the existing service response envelope.
Feedback additionally returns positive/negative counts, positiveRate and scope
metadata. Counts apply to the entire filtered set, not only the returned page.

No matches: total=0, totalPages=0, empty items and both navigation flags false.
Out-of-range page: empty items, preserve total/totalPages, hasNextPage=false;
hasPreviousPage=true if there are matches and page>1. Stable tie ordering prevents
duplicates caused solely by equal timestamps; concurrent writes across separate
page requests can still shift offset-based pages. No cross-request snapshot or
cursor-based navigation is promised.

Examples and schemas: `contracts/examples/dashboard-feedback-document-operations.v1.json`,
`contracts/openapi/document-operations.v1.yaml` and `contracts/openapi/chat.yaml`.
The new tenant document route is exact and GET/HEAD/OPTIONS only in Kong; it does
not expose internal APIs or a tenant document mutation. Backend Origin/CSRF rules
for existing mutations remain unchanged.

## Operation and limits

Reuse DOCUMENT_OPERATIONS_ENABLED and FEEDBACK_REVIEW_ENABLED gates and existing
credentials/index migrations. No new secret, dependency, migration or worker is
required for this follow-up. It does not enable any gate in real configuration.
The existing backend operations CI also matches the new branch prefix.

Native replica-set tests cover combined filters, literal regex characters,
pagination/empty pages, date edges, course/tenant isolation, current lecturer
scope, selected-tenant mismatch and HTTP cache policy. Static gateway checks cover
exact public routing. Real Kong/Docker browser integration remains unverified;
the separately documented real ingestion worker dependency is unchanged.
