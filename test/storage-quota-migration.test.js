const { test } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { MongoMemoryReplSet } = require("mongodb-memory-server");

test("storage migration counts legacy sources, skips physically deleted private files and never resets a live account", { timeout: 120000 }, async () => {
  const mongo = await MongoMemoryReplSet.create({ binary: { version: "7.0.24" }, replSet: { count: 1, storageEngine: "wiredTiger" } });
  let connection;
  try {
    connection = await mongoose.createConnection(mongo.getUri("storage_migration_test")).asPromise();
    const db = connection.db, tenant = "a".repeat(24);
    const { initializeStorage } = await import("../scripts/storage-quota-migrate.mjs");
    await db.collection("documents").insertOne({ _id: "course", tenantId: tenant, byteSize: 60, status: "QUEUED" });
    await db.collection("personal_documents").insertMany([
      { _id: "pending", tenantId: tenant, byteSize: 40, status: "FAILED_UPLOAD" },
      { _id: "deleting", tenantId: tenant, byteSize: 20, status: "DELETING", deletedAt: new Date() },
      { _id: "gone", tenantId: tenant, byteSize: 999, status: "DELETED" }
    ]);
    const dry = await initializeStorage(db, connection.getClient(), tenant);
    assert.equal(dry.usedBytes, 80); assert.equal(dry.reservedBytes, 40);
    assert.equal(await db.collection("storage_accounts").countDocuments(), 0);
    await initializeStorage(db, connection.getClient(), tenant, true);
    assert.equal((await db.collection("storage_accounts").findOne({ _id: `tenant:${tenant}` })).allocatedBytes, 120);
    await db.collection("storage_accounts").updateOne({ _id: `tenant:${tenant}` }, { $set: { allocatedBytes: 121 } });
    assert.equal((await initializeStorage(db, connection.getClient(), tenant, true)).applied, false);
    assert.equal((await db.collection("storage_accounts").findOne({ _id: `tenant:${tenant}` })).allocatedBytes, 121);
    await initializeStorage(db, connection.getClient(), "b".repeat(24), true);
    assert.equal((await db.collection("storage_accounts").findOne({ _id: "tenant:" + "b".repeat(24) })).allocatedBytes, 0);
    await db.collection("documents").insertOne({ _id: "bad", tenantId: "c".repeat(24), byteSize: "100" });
    await assert.rejects(initializeStorage(db, connection.getClient(), "c".repeat(24), true));
    assert.equal(await db.collection("storage_accounts").countDocuments({ _id: "tenant:" + "c".repeat(24) }), 0);
    await db.collection("documents").insertOne({ _id: "large", tenantId: "d".repeat(24), byteSize: 3000000000, status: "QUEUED" });
    await initializeStorage(db, connection.getClient(), "d".repeat(24), true);
    const large = await db.collection("storage_accounts").aggregate([
      { $match: { _id: "tenant:" + "d".repeat(24) } },
      { $project: { allocatedBytes: 1, type: { $type: "$allocatedBytes" } } }
    ]).next();
    assert.equal(large.allocatedBytes, 3000000000);
    assert.equal(large.type, "long"); // JS numbers otherwise become BSON doubles above2GiB
  } finally { if (connection) await connection.close(); await mongo.stop(); }
});
