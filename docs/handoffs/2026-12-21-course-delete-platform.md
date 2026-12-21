# L04 Tenant/Platform decision and implementation handoff

Branch: feat/duy-tam-course-document-deletion-20261221. Main fetched and rebased first: 9dc0fd8. User clarified Duy Tam owns Platform/Kong; Document owner implements lifecycle. This branch adds gateway routing plus verification/documents only, not a Document delete handler.

## Six agreed decisions

1. DELETE /api/v1/courses/{courseId}/documents/{documentId} and GET .../deletion. Kong uses separate method-exact HTTPS routes, upstream document-service:8080, strip_path=false, retries=0. Both support OPTIONS; DELETE is never exposed on /deletion. IDs match existing version validation: course lowercase24hex, document ASCII alphanumeric/underscore/hyphen1–128.
2. Active assigned lecturers may delete every document of that active course, irrespective of uploader. Reuse CourseService.canAccessCourse(document:delete), no new uploader-only policy.
3. Active tenant owners/admins can delete documents in archived courses; lecturers cannot. Active membership/tenant checks remain mandatory.
4. Account retained version bytes in a later PR. L04 releases only the existing charged course:{documentId} entry; never refund uncharged version bytes. Tenant has no second byte ledger.
5. Release recorded quota once, only after S3 confirms related sources removed. Failed/partial deletion retains quota and retries safely.
6. Publish document.deleted via notification outbox only after cleanup completes and status becomes DELETED, controlled by NOTIFICATION_EVENTS_ENABLED; deduplicate retries.

## Document/Notification owner dependencies

Document must implement the two handlers using ReportingAuthorizationGateway.authorizeAction(..., document:delete), with current browser tokenAdmin session, selected tenant, Origin and CSRF. Reject actor delegation for this purpose. Tenant's reporting action requires CSRF/Origin context; forward it on progress authorization as well. Return existing 401/403/404 and dependency error semantics, never treat an upstream credential failure as session expiry.

Deletion acceptance must atomically set DELETING/deletedAt, increment fence, cancel old ingestion/index work, create durable cleanup and audit. Immediately exclude deleted/nonready documents from search. A lease/retry cleanup worker removes all retained/current S3 sources, pages, vectors and ingestion records; old workers may not republish data. Confirm object removal before idempotent ledger release, then mark DELETED/DONE and enqueue the deletion event once. Add a real vector cleanup worker shared with version purge; do not assert vector-cleanup readiness before tests pass. Do not enable flags automatically on production.

Notification owner must add document.deleted consistently to source DTO validation, Tenant context validation, contract and display mapping; preserve recipient binding and current tenant/course access checks. Existing main currently supports only completed/failed/invitation, so a route does not imply deletion events work.

## Platform implementation and limits

Runtime delta is Kong config only. No Tenant authorization/runtime rewrite, Document worker, quota accounting, notification runtime, frontend, secrets or migrations changed. Existing DELETE handler is absent on baseline main: backend may return404 until Document owner supplies it. Static route checks and real Auth/Tenant authorization regression do not establish Docker/Kong/Document deletion E2E or S3/vector/quota release behavior. No push, merge or deployment in this task.


## Verification and review

Build/typecheck passed; gateway config28/28, root Node58passed/10environment skips,
and real Auth/Tenant deletion authorization2/2 passed. Independent review approved
the Platform-only scope. Full evidence: docs/reports/2026-12-21/course-delete-platform-{test,review}.md.
No Docker/Kong/Document lifecycle E2E claim; no push/main merge/deployment.
