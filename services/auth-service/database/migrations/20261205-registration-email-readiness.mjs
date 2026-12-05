import mongoose from "mongoose";

/** Read-only preflight; never normalize, merge or delete legacy accounts. */
export async function inspectRegistrationEmails(db) {
  const accounts = db.collection("accounts-admin");
  let nonCanonical = 0;
  let invalid = 0;
  const counts = new Map();
  for await (const account of accounts.find({}, { projection: { email: 1 } })) {
    if (typeof account.email !== "string" || !account.email.trim()) {
      invalid += 1;
      continue;
    }
    const canonical = account.email.trim().toLowerCase();
    if (canonical !== account.email) nonCanonical += 1;
    counts.set(canonical, (counts.get(canonical) || 0) + 1);
  }
  const collisions = [...counts.values()].filter((count) => count > 1).length;
  const indexes = await accounts.listIndexes().toArray().catch((error) => {
    if (error.code === 26) return [];
    throw error;
  });
  const emailIndex = indexes.find((index) => Object.keys(index.key).length === 1 && index.key.email === 1);
  const compatible = (index) => Boolean(index?.unique && !index.sparse && !index.partialFilterExpression &&
    (!index.collation || index.collation.locale === "simple"));
  return {
    invalid, nonCanonical, collisions,
    uniqueEmailIndex: compatible(emailIndex),
    incompatibleEmailIndex: Boolean(emailIndex && !compatible(emailIndex))
  };
}

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === "--help") {
  console.log("AUTH_MIGRATION_URI=... node services/auth-service/database/migrations/20261205-registration-email-readiness.mjs --dry-run|--apply");
} else {
  try {
    if (args.length !== 1 || !["--dry-run", "--apply"].includes(args[0]) || !process.env.AUTH_MIGRATION_URI)
      throw new Error("Invalid arguments");
    await mongoose.connect(process.env.AUTH_MIGRATION_URI, { serverSelectionTimeoutMS: 5000, autoIndex: false });
    const db = mongoose.connection.db;
    const topology = await db.admin().command({ hello: 1 });
    if (!topology.setName && topology.msg !== "isdbgrid") throw new Error("Replica set required");
    const state = await inspectRegistrationEmails(db);
    if (state.invalid || state.nonCanonical || state.collisions || state.incompatibleEmailIndex)
      throw new Error("Legacy email/index remediation required");
    if (args[0] === "--apply" && !state.uniqueEmailIndex) {
      await db.collection("accounts-admin").createIndex({ email: 1 }, { unique: true });
      state.uniqueEmailIndex = true;
    }
    console.log(JSON.stringify({ mode: args[0], ...state, ready: state.uniqueEmailIndex }));
    if (!state.uniqueEmailIndex) process.exitCode = 1;
  } catch {
    console.error("Registration readiness failed. Check canonical email data, collisions, index compatibility, replica set and credentials. No account data was changed; connection values are hidden.");
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
