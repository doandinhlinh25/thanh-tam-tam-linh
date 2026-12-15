import mongoose from "mongoose";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

function assertReady(account, tenantId) {
  const fields = ["usedBytes", "reservedBytes", "allocatedBytes", "fileCount"];
  if (account.initialized !== true || account.tenantId !== tenantId || fields.some(field =>
    !["Long", "Int32"].includes(account[field]?._bsontype) || !Number.isSafeInteger(Number(account[field])) || Number(account[field]) < 0) ||
    Number(account.usedBytes) + Number(account.reservedBytes) !== Number(account.allocatedBytes))
    throw new Error("Existing storage account is not ready; reconcile offline without resetting live counters");
}

/** Offline initialization only: uploads/cleanup must be paused, never reset a live account. */
export async function initializeStorage(db, client, tenantId, apply = false) {
  if (!/^[a-f0-9]{24}$/.test(tenantId)) throw new Error("Invalid tenant selector");
  const accountId = `tenant:${tenantId}`; // avoid Spring's implicit ObjectId conversion of24-hex IDs
  const existing = await db.collection("storage_accounts").findOne({ _id: accountId }, { promoteValues: false });
  if (existing) {
    assertReady(existing, tenantId);
    return { tenantId, initialized: true, applied: false };
  }
  const rows = [];
  for (const [collection, scope] of [["documents", "course"], ["personal_documents", "personal"]]) {
    const cursor = db.collection(collection).find({ tenantId, status: { $ne: "DELETED" } });
    for await (const row of cursor) {
      if (typeof row.byteSize !== "number" && row.byteSize?._bsontype !== "Long") throw new Error("Legacy byteSize must be an integer");
      const bytes = Number(row.byteSize);
      if (!Number.isSafeInteger(bytes) || bytes < 1 || typeof row._id !== "string") throw new Error("Legacy document has invalid accounting metadata");
      rows.push({ _id: `${scope}:${row._id}`, tenantId, scope, documentId: row._id, bytes,
        state: ["UPLOADING", "FAILED_UPLOAD"].includes(row.status) ? "reserved" : "committed", updatedAt: new Date() });
    }
  }
  const usedBytes = rows.filter(r => r.state === "committed").reduce((n, r) => n + r.bytes, 0);
  const reservedBytes = rows.filter(r => r.state === "reserved").reduce((n, r) => n + r.bytes, 0);
  if (!Number.isSafeInteger(usedBytes + reservedBytes)) throw new Error("Storage total exceeds exact integer range");
  if (!apply) return { tenantId, initialized: false, usedBytes, reservedBytes, fileCount: rows.length };
  for (const name of ["storage_accounts", "storage_entries"]) {
    try { await db.createCollection(name); } catch (error) { if (error.code !== 48) throw error; }
  }
  await db.collection("storage_entries").createIndex({ tenantId: 1, state: 1 }, { name: "storage_tenant_state" });
  const session = client.startSession();
  let created = false;
  try {
    created = await session.withTransaction(async () => {
      const observed = await db.collection("storage_accounts").findOne({ _id: accountId }, { session, promoteValues: false });
      if (observed) { assertReady(observed, tenantId); return false; }
      for (const row of rows) await db.collection("storage_entries").insertOne(row, { session });
      const long = value => mongoose.mongo.Long.fromNumber(value);
      await db.collection("storage_accounts").insertOne({ _id: accountId, tenantId, initialized: true,
        usedBytes: long(usedBytes), reservedBytes: long(reservedBytes),
        allocatedBytes: long(usedBytes + reservedBytes), fileCount: long(rows.length), updatedAt: new Date() }, { session });
      return true;
    });
  } finally { await session.endSession(); }
  return { tenantId, initialized: true, applied: created, ...(created ? { fileCount: rows.length } : {}) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  let connection;
  try {
    const [tenant, mode, paused] = process.argv.slice(2);
    if (!["--dry-run", "--apply"].includes(mode) || !process.env.STORAGE_MIGRATION_URI || (mode === "--apply" && paused !== "--uploads-paused"))
      throw new Error("Usage: STORAGE_MIGRATION_URI=... node scripts/storage-quota-migrate.mjs tenantId --dry-run|--apply [--uploads-paused]");
    connection = await mongoose.createConnection(process.env.STORAGE_MIGRATION_URI).asPromise();
    console.log(JSON.stringify(await initializeStorage(connection.db, connection.getClient(), tenant, mode === "--apply")));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
  finally { if (connection) await connection.close(); }
}
