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
  // Preflight every source before any connection/DDL: an origin-only URI would
  // otherwise silently select Mongo's default "test" database.
  const targets = [["NOTIFICATION", notificationIndexes.inbox], ["TENANT", notificationIndexes.outbox], ["DOCUMENT", notificationIndexes.outbox]].map(([name, definition]) => {
    const uri = process.env[name + "_MONGODB_URI"];
    const match = typeof uri === "string" && uri.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^/?#]+)(?:\?[^#]*)?$/);
    if (!match || !decodeURIComponent(match[1]).trim()) throw new Error("An explicit owning database is required in " + name + "_MONGODB_URI");
    return { name, definition, uri };
  });
  let ready = true;
  for (const { name, definition, uri } of targets) {
    const connection = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 3000 }).asPromise();
    try {
      const current = await ensureNotificationIndex(connection.db, definition, process.argv.includes("--apply"));
      ready = ready && current;
      console.log(name + ": " + (current ? "ready" : "migration-required"));
    }
    finally { await connection.close(); }
  }
  if (!ready) process.exitCode = 2;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(() => { console.error("NOTIFICATION_MIGRATION_FAILED; inspect explicit URI/index configuration"); process.exitCode = 1; });
