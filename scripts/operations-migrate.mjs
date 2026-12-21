import mongoose from "mongoose";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

/** Additive indexes only. Legacy consent/progress is never invented or backfilled true. */
export const operationsIndexes = {
  document: {
    course_document_deletions: [
      { key: { state: 1, nextAt: 1, claimUntil: 1 }, name: "course_deletion_dispatch" },
      { key: { state: 1, recheckAt: 1 }, name: "course_deletion_reconcile" }
    ],
    document_versions: [{ key: { tenantId: 1, courseId: 1, documentId: 1, documentVersion: -1 }, unique: true, name: "version_history" }],
    document_version_cleanup: [
      { key: { state: 1, nextAt: 1, claimUntil: 1 }, name: "version_cleanup_dispatch" },
      { key: { kind: 1, state: 1, vectorLeaseUntil: 1 }, name: "version_cleanup_vector" }
    ],
    personal_documents: [
      { key: { tenantId: 1, ownerUserId: 1, idempotencyKey: 1 }, unique: true, name: "personal_upload_key" },
      { key: { tenantId: 1, ownerUserId: 1, deletedAt: 1, courseId: 1, createdAt: -1, _id: -1 }, name: "personal_owner_page" },
      { key: { status: 1, leaseUntil: 1 }, name: "personal_worker_lease" }
    ],
    personal_ingestion_outbox: [{ key: { status: 1, nextAt: 1, claimUntil: 1 }, name: "personal_dispatch" }],
    personal_document_cleanup: [{ key: { status: 1, nextAt: 1, claimUntil: 1 }, name: "personal_cleanup" }],
    documents: [{ key: { tenantId: 1, courseId: 1, status: 1, createdAt: -1, _id: -1 }, name: "ops_document_page" }],
    ingestion_attempts: [
      { key: { tenantId: 1, documentId: 1, requestedBy: 1, idempotencyKey: 1 }, unique: true, partialFilterExpression: { manual: true }, name: "ops_retry_idempotency" },
      { key: { status: 1, leaseUntil: 1 }, name: "ops_worker_lease" },
      { key: { tenantId: 1, documentId: 1, manual: 1, createdAt: -1 }, name: "ops_retry_rate" }
    ],
    ingestion_outbox: [{ key: { status: 1, nextAt: 1, claimUntil: 1 }, name: "ops_outbox_dispatch" }]
  },
  chat: { feedback: [{ key: { tenantId: 1, reviewVisible: 1, reviewCourseId: 1, createdAt: -1, _id: -1 }, name: "ops_review_page" }] }
};

export async function migrateOperations(db, service, apply) {
  const definitions = operationsIndexes[service];
  if (!definitions) throw new Error("Invalid service");
  const hello = await db.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== "isdbgrid") throw new Error("Replica set required");
  const missing = [];
  for (const [name, indexes] of Object.entries(definitions)) {
    const current = await db.collection(name).listIndexes().toArray().catch((error) => {
      if (error.code === 26) return [];
      throw error;
    });
    for (const index of indexes) {
      const existing = current.find((item) => item.name === index.name);
      if (existing) {
        if (JSON.stringify(existing.key) !== JSON.stringify(index.key) || Boolean(existing.unique) !== Boolean(index.unique) ||
          JSON.stringify(existing.partialFilterExpression) !== JSON.stringify(index.partialFilterExpression) ||
          existing.sparse || existing.hidden || existing.expireAfterSeconds !== undefined ||
          existing.collation && existing.collation.locale !== "simple") throw new Error("Index definition mismatch");
      } else {
        missing.push(name + ":" + index.name);
        if (apply) await db.collection(name).createIndexes([index]);
      }
    }
  }
  return { service, applied: apply, missing, ready: apply || missing.length === 0 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const service = process.argv[2], mode = process.argv[3];
  let connection;
  try {
    if (!operationsIndexes[service] || !["--dry-run", "--apply"].includes(mode) || !process.env.OPERATIONS_MIGRATION_URI)
      throw new Error("Usage: OPERATIONS_MIGRATION_URI=... node scripts/operations-migrate.mjs document|chat --dry-run|--apply");
    connection = await mongoose.createConnection(process.env.OPERATIONS_MIGRATION_URI, { autoIndex: false, serverSelectionTimeoutMS: 5000 }).asPromise();
    const report = await migrateOperations(connection.db, service, mode === "--apply");
    console.log(JSON.stringify(report));
    if (!report.ready) process.exitCode = 1;
  } catch { console.error("Operations migration failed; check mode, replica set, permissions and index compatibility. No user data was rewritten; connection values are hidden."); process.exitCode = 1; }
  finally { await connection?.close(); }
}
