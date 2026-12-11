# 0002 — Public Tenant/course read boundary

- Date: 2026-12-11.
- Status: ACCEPTED; direct-service implementation in PR 2A, gateway pending PR 2B.
- Approved by: user, “xác nhận duyệt plan, $cook”.
- Plan: [PR 2A](../plans/2026-12-11/public-tenant-course-pr-2a.md).

Tenant owns current membership/course authorization; Auth owns verified sessions.
Create four versioned authenticated reads with explicit DTOs and shared response
envelopes. Only active tenants/current membership are visible. Owners/admins read
their courses; lecturers and students read active assigned/enrolled courses.
Unavailable/unauthorized scoped objects share RESOURCE_NOT_FOUND, while session
failure and Auth/datastore outage remain distinct. No course mutation or content
capability follows from this metadata API.

Exact public routes will use service-owned Auth introspection and Tenant ACL,
following the existing dashboard boundary. Legacy OPA routes keep deny/fail-closed.
This decision supersedes the older assignment's universal OPA prerequisite only
for these four reads; it does not relax OPA or expose a legacy/admin prefix.

Two Auth checks and fresh read snapshots bound stale results within one request;
no atomic transaction spans the Auth and Tenant databases. Offset pagination is
deterministic for a fixed dataset, not a snapshot across requests. PR 2A proves
direct HTTP only. Public Kong HTTPS and frontend integration need later evidence.

The [Cook record](../reports/2026-12-11/2026-12-11-public-tenant-course-contract-cook.md)
maps the implementation to the approved tasks and the direct HTTP checks. This
ADR records the design decision; it is not a deployment or gateway verification.
