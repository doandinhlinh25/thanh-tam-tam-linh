# Tenant quota policy v1 dependency handoff

Implementation branch: `feat/duy-tam-tenant-quota-policy-20261218`.
Tenant/OpenAPI semantics implement the supplied tenant-quota-policy.md MVP.
See [policy and rollout](../architecture/tenant-quota-policy-v1.md),
[contract](../../contracts/openapi/tenant-chat-quota.v1.yaml) and
[examples](../../contracts/examples/tenant-chat-quota.v1.json).

Tenant now supplies plan defaults/overrides, pending-seat accounting, audit,
Vietnam-midnight tenant/user chat limits, explicit zero-disabled semantics,
distinct 429/409 reason codes, current authorization on replay and seven-day
receipt retention after an explicit readiness migration. Storage still uses
Document's PR44 ledger and the existing `/internal/storage/policy` contract;
there is no invented Tenant storage-reserve endpoint or cross-database access.

Chat owner: integrate the 1.0.0 quota response, map tenant/user exhaustion to the
client without calling Retrieval/LLM, preserve the same UUID on retries and turn
off independent tenant counting in staging/prod. Coordinate all-writer stop and
migration before activation. The existing Chat success parser tolerates optional
snapshot fields; its failure enum/mapping still needs this handoff. This branch
does not change Chat runtime or frontend. No-course Chat remains subject to its
separate authorization contract; this consume path still requires a course.

Document owner: keep byte reserve/commit/release and physical-deletion accounting
inside the existing Document ledger. Plan storage totals now use Tenant policy
fallbacks. Coordinate a real reservation fence before permitting online quota
decreases; a usage snapshot alone is insufficient. Add zero-cap reason mapping
and plan-specific 10/25/50 MiB file caps in Document when that contract is reviewed.
Tenant conservatively refuses all storage decreases until this fence exists.

Chat/model owner: apply Free1024/Pro2048/Enterprise2048 output-token caps in its
runtime; this Tenant-only work does not claim those caps are active. Monthly USD
budgets, pricing and reserve/commit/release costs are phase 2 and are not enabled.

No secrets are shared in this handoff. Service credentials remain the existing
distinct CHAT_SERVICE_TOKEN, DOCUMENT_SERVICE_TOKEN and Auth introspection
credentials. Membership/course policy is reused, not duplicated. Production
migration, deployment and main merge are outside this task.

Implementation commits before main integration:
- `a92ec25f53cdc25e7b32413f7680e42a7379a303`: plan/admin/member/course policy.
- `6453255`: atomic daily chat limits, receipt retention and migration/contract.

See the committed test and independent review reports for validation and the
remaining consumer rollout requirements. No deployment has been performed.
