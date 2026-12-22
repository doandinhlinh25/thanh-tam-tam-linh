# AI usage reporting

Branch `feat/duy-tam-ai-usage-reporting-20261215`, base fresh main `c33e144`.
Backend only. Published in PR #49 after explicit authorization; no frontend
changes or main merge/deployment. Initial implementation commit: `990137b`.

## API

GET `/api/v1/tenants/{tenantId}/ai-usage` with tokenAdmin cookie and X-Tenant-Id
equal to the path tenant. Optional query parameters:

| Parameter | Meaning |
|---|---|
| from / to | UTC YYYY-MM-DD, inclusive/exclusive, at most93 days; defaults last7 days including today |
| courseId | Exact course in current authorized scope |
| model | Exact case-sensitive model string, not a regex |
| groupBy | day, course, model, day-course-model |
| page / pageSize | Group pagination; maximum100 rows per page, page at most10000 |

OpenAPI: [public report](../../contracts/openapi/ai-usage.v1.yaml),
[internal scope](../../contracts/openapi/reporting-authorization.v1.yaml),
[JSON requests](../../contracts/examples/ai-usage.v1.json).

Totals cover the complete filtered window. Items contain only aggregate day,
course name/ID, model and counters. Unused dimensions are null; groupBy tells
which dimensions are active. Null model in a model group means an unreported or
invalid model. Empty days are not expanded into artificial zero rows. Course/
model totals are not tenant-wide totals and cannot reveal unauthorized courses.
No prompts, answers, owner IDs, conversation/message IDs, source snippets or
credentials appear in the report.

## Existing data and metric semantics

Chat already writes model_usage in the same transaction as the assistant answer.
requestCount counts persisted assistant responses, including refusal/no-LLM
responses. llmCallCount counts recorded llmCalled=true separately. Requests that
fail before persistence and evaluation-run cases are not represented; the API
does not claim provider billing or all inbound HTTP request accounting.

Each token field sums its recorded nonnegative BSON int/long values independently,
without recalculating provider totalTokens or inventing missing usage. Missing,
negative, bool, floating or oversized token values contribute zero and increment
invalidTokenRecordCount. Model-unavailable records increment modelUnavailableRequests.
Overflow beyond JavaScript-safe integer totals is an explicit503 error, not a
rounded/partial success. These quality indicators cannot reconstruct missing data.

Accounting survives conversation history deletion: reports do not join to or
depend on conversation content. Only currently authorized course IDs are included;
personal/no-course and deleted/unreadable-course records are excluded from course
report totals. They can still affect the existing tenant-wide Chat limiter.

Report scope requires scalar tenant/course strings and BSON date fields.
Malformed legacy scope arrays are excluded rather than matching array elements.
Exact model filtering also requires a scalar string model field; invalid models
remain in the unfiltered unknown-model group only when their scope is valid.

## Remaining quota: two different ledgers

| Response field | Actual source and meaning |
|---|---|
| quota.chatRuntime | CHAT_TENANT_DAILY_REQUEST_LIMIT and Chat model_usage count using the exact existing UTC-day count_since filter |
| quota.tenantReservations | Tenant quota.maxDailyChats and chat_quota_daily for the current Vietnam day (source tenant.chat_quota_daily, with its own timezone and resetAt). This is the allowance Chat enforces when CHAT_QUOTA_SOURCE=tenant |

With CHAT_QUOTA_SOURCE=tenant, Chat consumes the Tenant allowance and the local
limiter must be 0; see tenant-quota-policy-v1.md. Neither ledger is substituted for
the other. chatRuntime covers the current UTC day and tenantReservations the current
Vietnam day. Both are tenant-wide and independent of report date/course/model
filters. Payloads from older Tenant builds (source tenant.daily_usage, UTC day)
remain readable. They are not added
together and are not distributed atomic snapshots across databases. Each has its
own provenance/as-of semantics. Midnight rollover can require409/retry.

CHAT_TENANT_DAILY_REQUEST_LIMIT=0 disables that runtime limiter: limit/remaining
are null, not zero remaining. Configured finite remaining is clamped at0 if used
exceeds the limit. Tenant configured maxDailyChats=0 is a real zero reservation
limit, not an unlimited marker. Legacy tenants use the same hydrated Mongoose
defaults as QuotaService; missing quota fields are not silently treated as zero.

No per-course/model request/token limits, historical limit snapshots, token pricing
or billing counters exist. The API explicitly reports those capabilities as false.
It does not invent historical remaining quotas or divide a tenant limit among
courses/models. A quota snapshot is informational, not an allocation or admission
guarantee; existing limiter concurrency/enforcement behavior remains unchanged.

## Trust, scope and errors

Tenant's new usage:read reporting action reuses current Auth identity, active
membership, management role and CourseService.canAccessCourse(course:read).
Only CHAT_SERVICE_TOKEN can request this action; Document credentials cannot.
Owner/admin get current tenant quota. Lecturers receive only assigned/readable
course aggregates and quota:null; no tenant-global usage query is performed for
them. Student/platform role alone does not grant management reporting access.

The public endpoint requires the selected tenant header and cookie, ignores no
caller-supplied identity and rejects delegation headers. After reading, Chat
rechecks identity/role/course fingerprint before releasing any data. A changed
scope yields409 SCOPE_CHANGED; the client must retry rather than consume stale
rows. Session invalidity remains401, wrong upstream service credentials become503.
No successful empty report is returned for an authorization/storage failure.

Responses are no-store. Unknown/duplicate queries and GET bodies are rejected.
Upstream scope body is bounded to4 MiB/5000 courses and a four-second overall
authorization deadline. Mongo operations use maxTimeMS2500; the report has an
18-second overall deadline, and Kong25 seconds/no retries. Aggregates/pagination
and the manager Chat counter read in a short Mongo transaction. No write or
quota consumption is performed by the reporting API.

## Configuration, migration and rollout

AI_USAGE_REPORTS_ENABLED=false by default in Chat. Reuses existing
TENANT_SERVICE_URL and CHAT_SERVICE_TOKEN; no new Auth secret or role.
Deploy the compatible Tenant action before enabling the Chat flag. Existing
feedback/document/evaluation actions and response shapes omit the new quota field
and remain unchanged. Frontend demo flows are not wired by this backend task.

Use the existing Chat Mongo replica set and additive reporting index:

```sh
cd services/chat-service
python -m scripts.ai_usage_migrate
```

The index is tenantId/courseId/createdAt; the existing tenant/time index remains
the Chat quota counter index. No rows, token values or historical quota records
are rewritten/backfilled. Migration is not run against real data in this task.
Rollback disables the report flag and preserves usage records/indexes. Large
scope/range aggregation can time out: narrow the date/course filters; no latency
SLA or partial report is promised.

Before production enablement, validate actual Gateway/Chat/Tenant acceptance,
credential wiring, Mongo grants/indexes and representative data sizes. Native
Mongo/Auth/Tenant tests do not constitute independent deployment approval.
