# Tenant source storage accounting

Tenant owns maxStorageMB and active membership. Document owns storage_accounts
and storage_entries in its own Mongo replica set. Neither accesses the other's
database. Existing Document credential is reused; no new secrets/provider.

`GET /api/v1/tenants/{tenantId}/storage` requires exactly one matching X-Tenant-Id
and tokenAdmin session. Tenant owner/admin authority is checked before and after
the read. The response contains totals only, never private filenames or owners.
Tenant internal endpoints stay off the public gateway. See
`contracts/openapi/storage-quota.v1.yaml` and examples JSON.

Counters: allocatedBytes=usedBytes+reservedBytes; remaining=max(0,limit-allocated).
fileCount counts currently allocated source objects/reservations. Used means
durable metadata and charged source bytes, not that ingestion completed.
Storage limits count original source files only, across course and private
libraries. Derived artifacts/vectors/backups are not reported as bucket usage.
The existing maxStorageMB is interpreted as units of1048576 bytes.

Before writing S3, reserve a positive byte count in a short Mongo transaction.
The per-tenant account write serializes concurrent reservations. Duplicate
document reservations do not add bytes twice. After metadata is durable, move
reserved to used without changing allocated. Queue failure does not refund a
stored source. Reprocess does not upload or count its source again.

Confirmed S3 removal allows idempotent refund. Private deletion is logical first;
its existing cleanup worker waits for old leases, removes the prefix, then
releases storage and marks DELETED within the Mongo transaction. S3 failure or
partial deletion keeps the full charge. Quota denial records no reservation and
does not write S3. A private FAILED_UPLOAD after an uncertain S3 error keeps its
reservation and can be retried/deleted through existing library operations.

Course upload races may briefly reserve two distinct candidate objects; the
loser is refunded after confirmed cleanup, leaving only the winner charged.
If the temporary quota is full the retry can return409 before the first request
completes; retrying its same key after completion reuses the stored winner.

Unknown Mongo insert outcomes must not delete a possibly committed object. With
quota enabled, retain the source and reservation. Same-key replay repairs the
commit if metadata exists. Orphan reservations after crashes/unknown outcomes
require offline operator reconciliation against Document metadata and S3 while
writers are paused; there is deliberately no automatic TTL refund. This feature
does not add a generic automatic orphan deletion engine. Account inconsistencies
fail closed. Existing behavior is preserved while the feature is disabled.

Lower limits block only new reservations; existing files remain readable and
deletable. Summary reports overQuota. A policy read is bounded and fresh for each
reserve; policy changes concurrent with that read apply to subsequent checks.
This is not a distributed transaction with Tenant policy edits.

## Initialize and enable

1. Deploy code with DOCUMENT_STORAGE_QUOTA_ENABLED=false. Pause course/private
   uploads and cleanup before initialization. Do not initialize with live writers.
2. Set STORAGE_MIGRATION_URI to Document's database using a migration principal.
   Run `node scripts/storage-quota-migrate.mjs <tenantId> --dry-run`.
3. Inspect totals. Resolve malformed legacy byteSize metadata. FAILED_UPLOAD/
   UPLOADING sources are conservatively reserved; DELETING is still charged.
   DELETED private files are omitted because cleanup has already confirmed removal.
4. Apply `node scripts/storage-quota-migrate.mjs <tenantId> --apply --uploads-paused`.
   It creates collections/indexes and transactionally initializes entries/account.
   Each tenant, including empty/new tenants, requires initialization. Existing
   accounts are not overwritten. Do not reuse this command to reset a live ledger.
   Existing accounts must pass integer/tenant/readiness/arithmetic validation;
   a present but invalid record is never reported ready. Concurrent initialization
   reports applied only for the transaction which actually created the account.
5. Configure DOCUMENT_STORAGE_TENANT_URL as Tenant's HTTP(S) origin, e.g.
   `http://tenant-service:8080`. Existing DOCUMENT_SERVICE_TOKEN must match Tenant.
   Grant the Document runtime read/write on both new collections.
6. Verify authenticated quota reads and S3 cleanup, then enable the flag and
   resume writers. No frontend change or production migration was performed here.

If quota is disabled while uploads continue, counters stop following those
writes. Before enabling again, pause writers and reconcile the ledger; do not
blindly reuse stale counters or delete account records. Course source deletion
has no existing public API and is not introduced in this feature; it cannot
refund files that no implemented deletion flow has removed.
