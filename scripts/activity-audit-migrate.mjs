import mongoose from "mongoose";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
export const activityIndexes = [
  { key: { tenantId: 1, createdAt: -1, _id: -1 }, name: "activity_tenant_time" },
  { key: { tenantId: 1, userId: 1, createdAt: -1, _id: -1 }, name: "activity_actor_time" },
  { key: { tenantId: 1, courseId: 1, createdAt: -1, _id: -1 }, name: "activity_course_time" }
];
export async function migrateActivity(db, apply = false) {
  const current = await db.collection("tenant_audit_logs").listIndexes().toArray().catch(error => { if (error.code === 26) return []; throw error; });
  const missing = [];
  for (const index of activityIndexes) {
    const found = current.find(value => value.name === index.name);
    if (found && (JSON.stringify(found.key) !== JSON.stringify(index.key) || found.unique || found.hidden || found.sparse ||
      found.partialFilterExpression || found.expireAfterSeconds !== undefined || (found.collation && found.collation.locale !== "simple")))
      throw new Error("Activity index definition mismatch");
    if (!found) { missing.push(index.name); if (apply) await db.collection("tenant_audit_logs").createIndex(index.key, { name: index.name, collation: { locale: "simple" } }); }
  }
  return { applied: apply, missing, ready: apply || missing.length === 0 };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  let connection;
  try {
    if (!process.env.ACTIVITY_MIGRATION_URI || !["--dry-run", "--apply"].includes(process.argv[2])) throw new Error("Set ACTIVITY_MIGRATION_URI and pass --dry-run or --apply");
    connection = await mongoose.createConnection(process.env.ACTIVITY_MIGRATION_URI).asPromise();
    console.log(JSON.stringify(await migrateActivity(connection.db, process.argv[2] === "--apply")));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
  finally { if (connection) await connection.close(); }
}
