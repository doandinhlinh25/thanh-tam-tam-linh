# Course document versions — IMPLEMENTATION REQUESTED

User directly requested replace/history/restore/reprocessing/related cleanup and
selected **course documents first**. Backend only; frontend unchanged; no push.
Base explicitly fetched main `c33e144`; branch
`feat/duy-tam-document-versioning-20261215`. No changes to personal library scope.

Verified: documents already have integer documentVersion, canonical version job
IDs, fenced worker attempts and ingestion outbox. No version history exists.
Document has S3 read/delete-prefix adapters but no real vector-store/search owner
implementation. Do not pretend vector deletion or ingestion E2E is implemented.

## Atomic feature tasks / acceptance

1. Stable root document ID, monotonic version numbers, immutable retired source
   snapshots, bounded list/detail; synthesize only the current legacy version,
   never invent missing past versions.
2. Replace validated PDF with expectedVersion CAS + scoped idempotency receipt.
   Restore copies retained source into a new version; never decrement/reuse version
   numbers or reactivate old worker generations. New version gets fresh fenced
   attempt/job/outbox in the same Mongo transaction as root/history/receipt.
3. Durable pre-upload reservation and orphan cleanup, so S3/Mongo failure leaves
   the previous version intact. Same accepted key replays acceptance, never rolls
   the root back. Concurrent mutation has one CAS winner; no speculative S3 delete
   after an uncertain transaction commit.
4. Reuse Tenant course read/upload/delete authority, session and CSRF. Authorize
   before multipart parse; recheck after S3 and before committing acceptance.
   Current/busy versions cannot be purged, restores cannot use purging sources.
5. Explicit purge -> durable S3 and version-scoped vector-cleanup task. Only a
   dedicated worker credential + current lease can attest external vector cleanup;
   no PURGED success until S3 and worker ack + Mongo metadata cleanup finish.
6. Old source history stays retained by default. Destructive purge is explicit;
   no deleting old blobs automatically on replace/restore. Old callbacks stay
   fenced by documentVersion/currentAttemptId. Cleanup only server-generated
   exact prefixes/version filters, never a whole course/document namespace.
7. Version mutations default off, additionally require existing worker-v2 readiness
   and external current-version/generation search-fence readiness. New cleanup
   worker contract is gated; actual vector owner must implement it before purge
   can finish. No new ingestion/vector engine or production data migration.
8. Add OpenAPI/examples/index migration/flags/gateway/CI and native Mongo/S3-adapter
   and HTTP tests. Run root build/typecheck/test + Java native regression, review
   real diff/scope/secrets, then one coherent local feature commit per AGENTS.md.

This direct execution instruction controls workflow progression; no separate
plan approval or global remote-push authorization is claimed. The state machine,
source adapter/auth integration and contracts are one indivisible feature.
