import mongoose from "mongoose";
import { pathToFileURL } from "node:url";

export const notificationIndexes = {
  inbox: { collection: "notifications", name: "notification_owner_time", key: { recipientUserId: 1, createdAt: -1, _id: -1 } },
  outbox: { collection: "notification_outbox", name: "notification_pending", key: { sent: 1, createdAt: 1, _id: 1 } }
};

/** Additive indexes only; explicit per-service URI, dry-run unless --apply. */
export async function ensureNotificationIndex(db, definition, apply = false) {
  const metadata = await db.listCollections({ name: definition.collection }).toArray();
  if (metadata[0]?.options?.collation?.locale && metadata[0].options.collation.locale !== "simple") throw new Error("Collection must use simple collation");
  if (metadata.length === 0) {
    if (!apply) return false;
    await db.createCollection(definition.collection, { collation: { locale: "simple" } });
  }
  const indexes = await db.collection(definition.collection).indexes();
  const existing = indexes.find((item) => item.name === definition.name);
  if (existing) {
    if (JSON.stringify(existing.key) !== JSON.stringify(definition.key) || existing.hidden || existing.sparse || existing.partialFilterExpression || existing.expireAfterSeconds !== undefined || existing.unique || (existing.collation && existing.collation.locale !== "simple")) throw new Error("Conflicting notification index");
    return true;
  }
  if (apply) await db.collection(definition.collection).createIndex(definition.key, { name: definition.name, collation: { locale: "simple" } });
  return apply;
}

async function main() {
  if (process.argv.slice(2).some((arg) => arg !== "--apply")) throw new Error("Only --apply is supported");
  for (const [name, definition] of [["NOTIFICATION", notificationIndexes.inbox], ["TENANT", notificationIndexes.outbox], ["DOCUMENT", notificationIndexes.outbox]]) {
    const uri = process.env[name + "_MONGODB_URI"];
    if (!uri) throw new Error("Missing " + name + "_MONGODB_URI; include the owning database in URI");
    const connection = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 3000 }).asPromise();
    try { console.log(name + ": " + (await ensureNotificationIndex(connection.db, definition, process.argv.includes("--apply")) ? "ready" : "migration-required")); }
    finally { await connection.close(); }
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(() => { console.error("NOTIFICATION_MIGRATION_FAILED; inspect explicit URI/index configuration"); process.exitCode = 1; });
