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
