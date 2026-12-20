# AI usage reporting — IMPLEMENTATION REQUESTED

Direct request: total questions, tokens and remaining quota by day/course/model.
Backend only; frontend unchanged. Base explicitly fetched main `c33e144`.
Branch: `feat/duy-tam-ai-usage-reporting-20261215`.

## Verified scope and decisions

Chat model_usage stores one record per persisted assistant answer in the answer
transaction. Records include tenant/course, llmCalled, model and three token fields.
Chat's runtime daily limiter counts those records using
CHAT_TENANT_DAILY_REQUEST_LIMIT; 0 disables that limiter. Tenant separately tracks
explicit quota reservations in daily_usage against quota.maxDailyChats. Chat does
not currently consume that reservation endpoint. Do not merge the two ledgers or
invent historical/per-course/per-model quota limits.

Reuse Tenant ReportingAuthorizationService/CourseService.canAccessCourse via a
new usage:read action for CHAT_SERVICE_TOKEN only. Managers see current tenant
quota from both sources; lecturers see only currently authorized courses and no
tenant-wide counts. Students/platform role alone cannot read management reports.
Course-bound counters only, no personal content or per-user identifiers.

## Implementation and acceptance

1. Add GET /api/v1/tenants/{tenantId}/ai-usage, selected tenant/session required,
   bounded UTC date range (exclusive to), exact course/model filters, groupBy
   day/course/model/day-course-model, paginated groups and matching totals.
2. New usage:read internal reporting scope returns manager-only current Tenant
   reservation quota; no change to existing reporting responses/actions.
3. Aggregate recorded counters on Mongo, use a short transaction for report and
   Chat current-day counter. Recheck live scope before releasing any result;
   return SCOPE_CHANGED if identity/role/course window changes.
4. Count persisted responses separately from LLM calls. Expose missing/invalid
   recorded token/model quality, never fabricate pricing or missing consumption.
5. Keep quotas tenant/current-UTC-day scoped, independent of query filters. No
   historical quota snapshots or course/model token quotas exist.
6. Default-off Chat flag, additive reporting index, exact gateway route, OpenAPI,
   JSON samples, CI scope and real Mongo/HTTP tests. Preserve existing Chat and
   Tenant behavior and all frontend. No write/report event backfill.
7. Run targeted/full Chat, Node build/typecheck/regression and self-review,
   secret/diff/scope checks. Keep one coherent local feature commit per current
   AGENTS.md (Tenant contract and Chat consumer are an atomic feature).

The execution request serves as plan authorization under current AGENTS.md.
No main integration, remote push, PR or deployment requested for this feature.
