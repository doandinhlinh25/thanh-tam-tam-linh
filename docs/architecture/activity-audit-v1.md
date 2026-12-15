# Tenant activity audit reads

Tenant owns tenant_audit_logs and serves activity list/detail/export to current
tenant owners/admins. It reads identity through existing AuthClient; no database
join to Auth and no guessed binding between global security logs and a tenant.
Document operation logs and Chat runtime logs remain separate. Every list/JSON
export explicitly returns coverage.sources=[tenant], includesFailedAttempts=false
and legacyCourseAttribution=unavailable. CSV rows have source/version columns.

New course CRUD, lecturer assignment/removal, student enrollment/drop, member
add/role/revoke, invitation create/revoke/accept/resend-request and Tenant writes
record structured action and IDs. Audit writes share the existing Mongo
transaction with the change: an audit insertion failure aborts the business write.
No sensitive before/after values, body payloads, cookies, password/MFA material,
invitation tokens, email addresses or document content are recorded/exported.
Optional service actor parameters preserve existing internal signatures; the
authenticated platform controllers pass the verified actor. A direct internal
platform service call without an actor is not retroactively attributed to owner.

outcome=committed means Tenant DB work committed, not that external email was
delivered. invitation:resend:requested records the committed authorization step;
invitation:create records the new pending invitation, including when delivery
subsequently fails. Failed/denied/rolled-back operations are not success events.
This feature does not add a security failure-attempt or mail-delivery audit engine.

Existing tenant_write entries are retained as version1 with nullable course and
resource metadata. Never infer their course from current memberships or nearby
timestamps. Filtering by course naturally excludes un-attributed legacy rows.
No historical action/resource backfill is performed. New writes are version2.
There are no public update/delete methods for audit rows; this is not a claim
that database administrators cannot modify stored data or a cryptographic ledger.

## Public contract

See contracts/openapi/activity-audit.v1.yaml and corresponding examples JSON.

- GET /api/v1/tenants/{tenantId}/activity
- GET /api/v1/tenants/{tenantId}/activity/{eventId}
- GET /api/v1/tenants/{tenantId}/activity/export?format=json|csv

Require current tokenAdmin and exactly one matching X-Tenant-Id. Only active
tenant owner/admin membership; lecturer/student and platform role alone do not
grant tenant audit access. Recheck identity and membership after query/export
generation before responding. Deleted course IDs remain searchable by current
tenant managers. Inactive/deleted tenants are denied; their log rows are retained.

q is a literal substring of the action code, never regex. userId means actor;
targetUserId filters affected-user IDs only where recorded. User names/emails
are not searched or resolved here. Unknown/duplicate query keys, invalid IDs,
unbounded pagination and GET bodies are rejected. Date filters require RFC3339
with timezone, from inclusive/to exclusive and a maximum366-day interval.
Default window is30 days ending at request time. Older history can be requested
using another bounded interval. Reuse returned window from page1 to reduce
pagination drift; ordering is createdAt descending then _id descending.

Each Mongo operation has a2.5s limit, Auth calls3s. List uses a single facet for
matching items/count, projects approved metadata and caps pages at100 rows.
Exports have no page/offset parameters: at most5000 rows and4MiB, otherwise413
EXPORT_TOO_LARGE asks the caller to narrow filters. There is no silent truncation.
CSV quotes cells, neutralizes spreadsheet formula prefixes and includes UTF8 BOM;
JSON preserves strings. Both are no-store/nosniff attachments under current ACL.
No snapshots are stored or shareable export URLs issued.

CORS router is constructed after dotenv loads and mounted before the generic
Tenant CORS middleware, so selected-tenant preflight is supported without
changing existing routes. Gateway exposes exact HTTPS GET/OPTIONS activity shapes
only; no internal/admin audit database route is published.

## Enablement

No new secrets/dependencies. Existing Auth/Tenant connection settings apply.
Set ACTIVITY_MIGRATION_URI to Tenant's Mongo database for a migration principal:

```
node scripts/activity-audit-migrate.mjs --dry-run
node scripts/activity-audit-migrate.mjs --apply
```

Migration only adds named tenant/time, actor/time and course/time indexes. It
rejects a mismatched existing index definition and never rewrites legacy rows.
Hidden, sparse, partial, TTL or non-simple-collation variants are not considered
ready substitutes. Migration reports the mismatch rather than dropping/unhiding
an existing production index; an operator must resolve the definition explicitly.
New indexes explicitly use simple collation in both migration and Mongoose so
collection-default collation cannot produce indexes rejected by the next dry-run.
Mongoose's existing autoIndex deployment behavior remains as configured; operators
should run migrations explicitly under their normal production index policy.
Set ACTIVITY_AUDIT_ENABLED=true to enable reads after verification. The flag does
not disable source audit writes. Rollback reads by disabling it; retain all logs.
Production principal/grants, real Gateway acceptance and independent review remain
deployment work; no production changes are performed by implementation tests.
