# Tenant quota policy v1

This supplements the existing Tenant service. Tenant owns plan policy and chat
allowance; Document retains the existing PR44 physical-byte ledger. Frontend,
membership authorization, CourseService.canAccessCourse and Auth session
introspection are reused unchanged.

| Limit | Free | Pro | Enterprise |
|---|---:|---:|---:|
| Active users plus live pending invitations | 50 | 500 | 5000 |
| Undeleted courses | 10 | 100 | 1000 |
| Storage MiB | 500 | 10240 | 102400 |
| Tenant chats per Vietnam day | 100 | 2000 | 20000 |
| User chats per Vietnam day | 20 | 50 | 100 |

Zero disables the corresponding capacity; it never means unlimited. Missing
quota fields inherit the current plan, while malformed stored quotas fail
closed. A tenant needs at least one owner seat at creation.

Only existing platform-admin tenant routes may change plans and quotas. New
tenants track explicitly supplied overrides. Upgrades apply new plan defaults
and preserve these overrides. Legacy stored quota fields are conservatively
treated as overrides because their original administrative intent is unknown;
Mongoose-filled defaults are not mistaken for stored overrides. Admin may use
`resetQuotaOverrides: true` on the existing edit route to adopt plan defaults.
Implicit downgrades retain current quotas; an explicit reset is manual handling
and still passes all usage/storage checks. A metadata-only edit does not rebase
quotas. Changes and creation require a verified audit actor; failed audit writes
roll back quota changes and owner creation in the same transaction.

Seat checks include active, nondeleted memberships and unexpired pending
invitations, serialized through the existing tenant revision transaction. Accept
an invitation by consuming its reservation before adding membership, so the
same seat is not counted twice. Course caps count all undeleted courses.

Admin reductions cannot fall below live seats/courses or current-day chat use
(including the most-used user's count). Every storage decrease is conservatively
blocked with `QUOTA_STORAGE_REDUCTION_REQUIRES_RECONCILIATION` until Document
provides a fence against in-flight reservations. Reading a usage snapshot alone
would not prevent an older upload policy from reserving bytes concurrently.
There is no duplicate Tenant storage counter or new reserve API.

The existing Document policy endpoint now derives absent storage values from
the plan and can return zero policy bytes. Current Document code treats zero as
an unavailable policy; end-to-end disabled-storage reason mapping remains a
Document-owner dependency. This task does not claim that 25/50 MiB per-file caps
or 1024/2048 model output-token limits are enforced: those require the respective
Document/Chat runtime integrations. Monthly cost budgets, pricing,
reserve/commit/release cost accounting and maxDocuments remain outside this MVP.

## Daily chat contract and state

[OpenAPI v1.1.0](../../contracts/openapi/tenant-chat-quota.v1.yaml) and
[JSON examples](../../contracts/examples/tenant-chat-quota.v1.json) define the
existing `/internal/quota/chat/consume` path. It requires the Chat service
credential and live browser tokenAdmin session. Identity is derived by Auth;
body userId/actorId and foreign service credentials remain rejected. Course
authorization is still CourseService.canAccessCourse(), checked on every retry.
Membership/tenant lifecycle statuses retain their existing behavior.

An accepted request atomically updates tenant and user counters, the receipt,
the tenant revision/audit, and the old UTC reporting projection. There is no
refund in MVP. Tenant cap and user cap return 429 with different reasonCode,
limit/used/resetAt and Retry-After. Zero denies new consumes. A requestId reused
for another course/user returns 409 IDEMPOTENCY_CONFLICT. Case-normalized UUIDs
are scoped by tenant, and retries do not increment counters. Replay snapshot
fields describe original acceptance, not live remaining capacity; legacy replay
may contain only code/consumed/requestId. No private receipt fields are returned.

`chat_quota_daily` has unique `(tenantId,date,userId)` identities; null userId is
the tenant total. Vietnam days run from 17:00Z to 17:00Z. `daily_usage` retains its
UTC contract solely for existing reporting readers, not quota enforcement.
First use reconstructs the Vietnam day from retained timestamped receipts and
checks both intersecting UTC buckets for exact agreement. Missing/contradictory
evidence, malformed counters or policy fail closed; they are never treated as
free allowance. Per-user seeding is lazy and uses that user's accepted receipts.

## Offline migration and rollout

The migration tool reads only the explicitly configured Tenant database through
`TENANT_QUOTA_MIGRATION_URI`. It does not read Auth or Document databases.
No production migration or deployment is performed by this implementation task.

1. Coordinate with Chat to disable consumption, and stop **all** Tenant quota
   writers, including old-version replicas. Back up receipts and usage before
   enabling retention. A rolling mix of UTC and Vietnam-policy writers is unsafe.
2. Run `npm run quota:chat:migrate -- --dry-run`. Dry-run creates no collections,
   indexes or data. Correct any history, identity, counter or index mismatch
   explicitly; the tool never discards contradictory records or guesses counts.
3. With writers still stopped, run
   `npm run quota:chat:migrate -- --apply --writers-stopped`. This verifies history,
   detects case-colliding UUIDs, validates existing current-day counters,
   normalizes UUIDs and creates the required unique/history indexes. TTL on
   createdAt is **604800 seconds**, added only after those checks. It then records
   the version/timezone readiness marker. It does not reset tenant usage or
   silently rebase stored quotas. Repeating an approved apply is idempotent.
4. Deploy the v1 Tenant writer to every replica. The consume endpoint checks the
   actual index keys/options plus readiness marker and returns 503
   QUOTA_MIGRATION_REQUIRED when missing or wrong. It never creates TTL on startup.
5. Chat owner updates reason mapping (including distinguishing 429 from 409),
   keeps stable UUIDs across retries, forwards trusted session context, sets
   CHAT_TENANT_DAILY_REQUEST_LIMIT=0 in staging/production and enables its Tenant
   consumer only after contract/E2E verification. Unknown/dependency failures
   stay fail closed and must not cause logout or an automatic retry with a new ID.

TTL cleanup is asynchronous: the guarantee is idempotent replay within seven
days, and a receipt may remain longer until Mongo expires it. No guarantee is
made once a receipt has expired. Never shorten this TTL to test cleanup on real
data. The CLI reports only safe counts/status, not connection strings or secrets.

Rollback is a coordinated pause of consumption/writers, not a blind binary/data
revert. Keep receipts and counters, and do not resume a legacy UTC writer beside
v1. The UTC reporting projection remains available. Before re-enabling v1 after
any legacy writes, inspect/reconcile current-day counters and run readiness
again; mismatches are deliberately rejected. Expired receipts cannot be restored
by removing the TTL index, so retention rollback requires reviewed backup policy.


## Integrated Chat consumer (2026-12-21)

The main-based integration branch `feat/duy-tam-tenant-chat-quota-20261221`
reuses PR66 and completes the Python consumer. PR66 itself is not merged by
this local implementation task. The consume endpoint stays internal; browsers
continue to call course Chat through the existing API/Gateway route.

Production/prod/staging Settings default to `CHAT_QUOTA_SOURCE=tenant` and reject
an explicit local source. Tenant mode rejects nonzero
`CHAT_TENANT_DAILY_REQUEST_LIMIT`; configure it as **0**. Development-only local
mode retains its old UTC behavior. Missing credentials/client, readiness failures,
invalid responses and transport errors never enable a local fallback. The
service token and verified tokenAdmin cookie retain their existing roles;
browser-provided userId is never forwarded as authority.

Tenant is the sole allowance writer. Its Vietnam-day total and per-user counters,
receipt and UTC analytics projection commit together. Chat still records actual
answer/inference usage for reports and cost visibility; these observations are
not a second admission charge and are never added to Tenant's allowance count.
Tenant reporting reads `chat_quota_daily`, with timezone and next Vietnam midnight;
legacy `daily_usage` is not used to report remaining v1 allowance. Chat analytics
and the outer usage-report day remain UTC, while `tenantReservations` carries
its own Vietnam window. Legacy UTC report payloads remain readable for compatibility.

A new success must include the complete coherent snapshot; a legacy replay alone
may omit all snapshot fields. Chat validates UUID correlation (case insensitive),
strict nonnegative safe-integer counters, canonical day, Vietnam reset instant
and remaining arithmetic. Partial/malformed snapshots are 502, not free access.
Snapshots on replay describe original acceptance, never live remaining capacity.
The existing Chat operation state machine supplies a durable server operation ID,
including safe retries after a committed consume whose acknowledgement was lost.
Accepted quota is not refunded after provider/technical failures.

| Tenant response | Chat public behavior |
| --- | --- |
| 429 tenant cap | 429 CHAT_QUOTA_EXCEEDED, Retry-After |
| 429 user cap | 429 CHAT_USER_QUOTA_EXCEEDED, Retry-After |
| 401 SESSION_INVALID | 401 SESSION_INVALID |
| 401 SERVICE_CREDENTIAL_INVALID | 503 AUTH_DEPENDENCY_FAILURE; no logout |
| 403 ACCESS_DENIED | 403 COURSE_ACCESS_DENIED; no new consumption |
| 404 QUOTA_CONTEXT_NOT_FOUND | 404 TENANT_NOT_FOUND |
| 409 IDEMPOTENCY_CONFLICT | 409 CHAT_QUOTA_REQUEST_CONFLICT |
| 503 migration/history/policy | 503 AUTH_DEPENDENCY_FAILURE; no local fallback |
| transport timeout | 504 AUTH_DEPENDENCY_TIMEOUT; retry same logical key |
| invalid/mismatched success | 502 AUTH_DEPENDENCY_INVALID_RESPONSE |

Before activation, retain the coordinated stop/backup/dry-run/apply/all-writer
cutover above. Verify the deployment settings and the native HTTP acceptance
suite, then stage the same service credential outside Git. No production database
migration, environment-file secret change or deployment runs as part of this task.
The HTTP fixture uses actual Tenant routes and native replica-set MongoDB, with
synthetic Auth identities and AI responses; it is not full deployed Gateway/Auth/
Retrieval/LLM E2E. Full Python CI prepares Node dependencies explicitly so these
cross-service acceptance tests run instead of being silently skipped.
