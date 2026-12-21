import mongoose from "mongoose";
import { migrateChatQuota } from "../services/tenant-service/helpers/quota-migration.helper.ts";

const flags = new Set(process.argv.slice(2));
try {
  if ([...flags].some(flag => !["--dry-run", "--apply", "--writers-stopped"].includes(flag)) ||
      (flags.has("--dry-run") && flags.has("--apply"))) throw new Error("Invalid options");
  const uri = process.env.TENANT_QUOTA_MIGRATION_URI;
  if (!uri) throw new Error("Missing migration configuration");
  await mongoose.connect(uri, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 5000 });
  const result = await migrateChatQuota(mongoose.connection.db, { apply: flags.has("--apply"), writersStopped: flags.has("--writers-stopped") });
  console.log(JSON.stringify({ code: "success", ...result }));
} catch (error) {
  console.error(JSON.stringify({ code: "error", reasonCode: error?.reasonCode || "QUOTA_MIGRATION_FAILED" }));
  process.exitCode = 1;
} finally { await mongoose.disconnect(); }
