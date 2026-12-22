import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import Tenant from "../models/tenant.model";
import Membership from "../models/tenant-membership.model";
import Invitation from "../models/tenant-invitation.model";
import Audit from "../models/tenant-audit.model";
import { AuthClient } from "../helpers/auth.helper";
import { hashToken } from "../helpers/token.helper";
import { TenantService } from "../services/tenant.service";
import { MembershipService } from "../services/membership.service";
import { CourseService } from "../services/course.service";
import { ServiceError } from "../helpers/error.helper";
import { effectiveQuota, planQuota } from "../configs/quota-policy.config";
import { quotaDay } from "../helpers/quota-period.helper";
import { migrateChatQuota } from "../helpers/quota-migration.helper";
import { QuotaService } from "../services/quota.service";
import { DailyUsage, QuotaRequest, ChatDailyUsage } from "../models/quota-usage.model";
import { verifyQuotaHistory } from "../helpers/chat-quota-history.helper";
import { QUOTA_RETENTION_INDEX } from "../helpers/quota-index.helper";

let replica: MongoMemoryReplSet;
const account = AuthClient.getAccount;
const admin = new mongoose.Types.ObjectId().toString();
const identity = (id: string) => ({ id, email: `account-${id}@quota.test`, fullName: "Quota fixture", platformRole: "user" as const, tokenId: "a".repeat(43), csrfHash: "b".repeat(64) });
const reject = (code: string, status = 409) => (error: unknown) => error instanceof ServiceError && error.reasonCode === code && error.status === status;
const create = (plan: "free" | "pro" | "enterprise" = "free", quota = {}) => TenantService.createTenant({ name: "Quota tenant", code: new mongoose.Types.ObjectId().toString(), ownerId: admin, createdBy: admin, plan, quota });

before(async () => {
  replica = await MongoMemoryReplSet.create({ binary: { version: "7.0.24" }, replSet: { count: 1, storageEngine: "wiredTiger" } });
  await mongoose.connect(replica.getUri("quota_policy_fixture"));
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  await migrateChatQuota(mongoose.connection.db!, { apply: true, writersStopped: true });
  AuthClient.getAccount = async id => identity(id);
}, { timeout: 90000 });
after(async () => { AuthClient.getAccount = account; await mongoose.disconnect(); await replica?.stop(); });

test("plan defaults are distinct, missing fields inherit the plan and zero is never unlimited", async () => {
  for (const plan of ["free", "pro", "enterprise"] as const) {
    const tenant = await create(plan);
    assert.deepEqual(effectiveQuota(tenant), planQuota(plan));
    const hydrated = new Tenant({ name: "partial", code: "partial-" + plan, plan, quota: { maxDailyChats: 0 } });
    assert.equal(hydrated.quota.maxUsers, planQuota(plan).maxUsers);
    assert.equal(effectiveQuota(hydrated).maxDailyChats, 0);
  }
  assert.throws(() => effectiveQuota({ quota: { maxUsers: -1 } }), reject("QUOTA_POLICY_INVALID", 503));
  assert.throws(() => effectiveQuota({ quota: { maxDailyChats: null as any } }), reject("QUOTA_POLICY_INVALID", 503));
  for (const invalid of [1, "quota", [], new Date(), new mongoose.Types.ObjectId()]) assert.throws(() => effectiveQuota({ quota: invalid as any }), reject("QUOTA_POLICY_INVALID", 503));
  await assert.rejects(TenantService.createTenant({ name: "No actor", ownerId: admin }), reject("VALIDATION_FAILED", 400));
  await assert.rejects(create("free", { maxUsers: 0 }), reject("QUOTA_USERS_EXCEEDED"));
});

test("upgrades keep explicit overrides, downgrades retain limits and quota changes are audited", async () => {
  const tenant = await create("free", { maxCourses: 4 });
  const upgraded = await TenantService.updateTenant(tenant.id, { plan: "pro" }, admin);
  assert.equal(upgraded.quota.maxUsers, 500); assert.equal(upgraded.quota.maxDailyChatsPerUser, 50); assert.equal(upgraded.quota.maxCourses, 4);
  const downgrade = await TenantService.updateTenant(tenant.id, { plan: "free" }, admin);
  assert.equal(downgrade.quota.maxUsers, 500); assert.equal(downgrade.quota.maxStorageMB, 10240);
  assert.equal(await Audit.countDocuments({ tenantId: tenant._id, userId: admin, action: "tenant:quota:update" }), 2);
  const manual = await TenantService.updateTenant(tenant.id, { plan: "free", resetQuotaOverrides: true, quota: { maxStorageMB: 10240 } }, admin);
  assert.equal(manual.quota.maxUsers, 50); assert.equal(manual.quota.maxDailyChatsPerUser, 20);
  assert.equal(manual.quota.maxStorageMB, 10240);
  await assert.rejects(TenantService.updateTenant(tenant.id, { quota: { maxUsers: 2 } }), reject("VALIDATION_FAILED", 400));
});

test("legacy actual stored quotas remain overrides and admin can explicitly adopt new defaults", async () => {
  const tenant = await create("pro");
  await Tenant.collection.updateOne({ _id: tenant._id }, { $unset: { quotaPolicyVersion: "", quotaOverrides: "" }, $set: { quota: { maxUsers: 60, maxStorageMB: 500, maxCourses: 8, maxDailyChats: 80 } } });
  const unchanged = await TenantService.updateTenant(tenant.id, { plan: "enterprise" }, admin);
  assert.equal(unchanged.quota.maxUsers, 60); assert.equal(unchanged.quota.maxStorageMB, 500);
  assert.equal(unchanged.quota.maxDailyChatsPerUser, 100);
  const reset = await TenantService.updateTenant(tenant.id, { resetQuotaOverrides: true }, admin);
  assert.deepEqual(effectiveQuota(reset), planQuota("enterprise"));
  await assert.rejects(TenantService.updateTenant(tenant.id, { quota: { maxStorageMB: 1 } }, admin), reject("QUOTA_STORAGE_REDUCTION_REQUIRES_RECONCILIATION"));
  await Tenant.collection.updateOne({ _id: tenant._id }, { $set: { quota: "corrupt" as any } });
  await assert.rejects(TenantService.getTenantById(tenant.id), reject("QUOTA_POLICY_INVALID", 503));
});

test("active members plus unexpired pending invitations reserve seats for add, accept and reductions", async () => {
  const tenant = await create("free", { maxUsers: 2 });
  const invited = new mongoose.Types.ObjectId().toString(), outsider = new mongoose.Types.ObjectId().toString();
  const token = "native-quota-invitation-token";
  await Invitation.create({ tenantId: tenant._id, email: identity(invited).email, role: "student", tokenHash: hashToken(token), invitedBy: admin, expiresAt: new Date(Date.now() + 60000) });
  await assert.rejects(MembershipService.addMember({ tenantId: tenant.id, userId: outsider, role: "student", actorId: admin }), reject("QUOTA_USERS_EXCEEDED"));
  await assert.rejects(TenantService.updateTenant(tenant.id, { quota: { maxUsers: 1 } }, admin), reject("QUOTA_USERS_EXCEEDED"));
  await MembershipService.acceptInvitation(token, invited, identity(invited).email);
  assert.equal(await Membership.countDocuments({ tenantId: tenant._id, status: "active", deleted: false }), 2);
  assert.equal(await Invitation.countDocuments({ tenantId: tenant._id, status: "pending" }), 0);
});

test("zero course cap and expired invitations do not create capacity loopholes", async () => {
  const tenant = await create("free", { maxUsers: 2, maxCourses: 0 });
  await Invitation.create({ tenantId: tenant._id, email: "expired@quota.test", role: "student", tokenHash: hashToken("expired-quota-token"), invitedBy: admin, expiresAt: new Date(0) });
  await MembershipService.addMember({ tenantId: tenant.id, userId: new mongoose.Types.ObjectId().toString(), role: "student", actorId: admin });
  await assert.rejects(CourseService.createCourse({ tenantId: tenant.id, name: "Blocked course", code: "BLOCKED", createdBy: admin }), reject("QUOTA_COURSES_EXCEEDED"));
});

test("Vietnam quota resets at 17:00 UTC, including year and month rollover", () => {
  assert.equal(quotaDay(new Date("2026-12-31T16:59:59.999Z")).date, "2026-12-31");
  const next = quotaDay(new Date("2026-12-31T17:00:00Z"));
  assert.equal(next.date, "2027-01-01"); assert.equal(next.resetAt, "2027-01-01T17:00:00.000Z");
  assert.equal(quotaDay(new Date("2027-01-01T00:00:00Z")).date, "2027-01-01");
  assert.equal(quotaDay(new Date("2027-01-01T00:00:00Z")).start.toISOString(), "2026-12-31T17:00:00.000Z");
});

test("concurrent membership additions cannot consume the same final seat", async () => {
  const tenant = await create("free", { maxUsers: 2 });
  const results = await Promise.allSettled([new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()].map(user =>
    MembershipService.addMember({ tenantId: tenant.id, userId: String(user), role: "student", actorId: admin })));
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  const failure = results.find(result => result.status === "rejected") as PromiseRejectedResult;
  assert.ok(reject("QUOTA_USERS_EXCEEDED")(failure.reason));
  assert.equal(await Membership.countDocuments({ tenantId: tenant._id, status: "active", deleted: false }), 2);
  assert.equal(await Audit.countDocuments({ tenantId: tenant._id, action: "member:add" }), 1);
});

test("audit failure rolls the quota and revision back in the same transaction", async () => {
  const tenant = await create();
  const before = await Tenant.findById(tenant._id).lean();
  await mongoose.connection.db!.command({ collMod: "tenant_audit_logs", validator: { $jsonSchema: { required: ["quota_test_reject"] } } });
  try { await assert.rejects(TenantService.updateTenant(tenant.id, { quota: { maxUsers: 60 } }, admin)); }
  finally { await mongoose.connection.db!.command({ collMod: "tenant_audit_logs", validator: {} }); }
  const after = await Tenant.findById(tenant._id).lean();
  assert.equal(after!.quota.maxUsers, before!.quota.maxUsers);
  assert.equal(after!.revision, before!.revision);
  assert.equal(await Audit.countDocuments({ tenantId: tenant._id, action: "tenant:quota:update" }), 0);
});

test("audit failure also rolls back tenant creation and its owner membership", async () => {
  const code = new mongoose.Types.ObjectId().toString(), before = await Membership.countDocuments();
  await mongoose.connection.db!.command({ collMod: "tenant_audit_logs", validator: { $jsonSchema: { required: ["quota_test_reject"] } } });
  try { await assert.rejects(TenantService.createTenant({ name: "Must roll back", code, ownerId: admin, createdBy: admin })); }
  finally { await mongoose.connection.db!.command({ collMod: "tenant_audit_logs", validator: {} }); }
  assert.equal(await Tenant.countDocuments({ code }), 0);
  assert.equal(await Membership.countDocuments(), before);
});

async function chatFixture(quota = {}) {
  const tenant = await create("free", quota);
  const course = await CourseService.createCourse({ tenantId: tenant.id, code: "CHAT", name: "Chat fixture", createdBy: admin });
  return { tenant, course, consume: (requestId: string = randomUUID(), user: string = admin) => QuotaService.consumeChat(tenant.id, course.id, user, requestId) };
}
async function legacyReceipt(fixture: Awaited<ReturnType<typeof chatFixture>>, stamp: Date, requestId: string = randomUUID()) {
  const date = stamp.toISOString().slice(0, 10);
  await QuotaRequest.collection.insertOne({ tenantId: fixture.tenant._id, courseId: fixture.course._id,
    userId: new mongoose.Types.ObjectId(admin), requestId, date, createdAt: stamp, updatedAt: stamp });
  await DailyUsage.updateOne({ tenantId: fixture.tenant._id, date }, { $inc: { chatCount: 1 } }, { upsert: true });
  return requestId;
}

test("concurrent retries consume once, canonical UUID case is stable and snapshots expose only contract fields", async () => {
  const fixture = await chatFixture(); const id = randomUUID();
  const results = await Promise.all(Array.from({ length: 8 }, (_, i) => fixture.consume(i % 2 ? id.toUpperCase() : id)));
  assert.equal(results.filter(result => result.consumed).length, 1);
  assert.equal(await QuotaRequest.countDocuments({ tenantId: fixture.tenant._id }), 1);
  const counters = await ChatDailyUsage.find({ tenantId: fixture.tenant._id }).lean();
  assert.deepEqual(counters.map(counter => counter.chatCount).sort(), [1, 1]);
  assert.equal((await DailyUsage.findOne({ tenantId: fixture.tenant._id }))!.chatCount, 1);
  await QuotaRequest.collection.updateOne({ tenantId: fixture.tenant._id, requestId: id }, { $set: { "result.privateSecret": "never-return-this" } });
  assert.ok(!JSON.stringify(await fixture.consume(id)).includes("never-return-this"));
  const otherCourse = await CourseService.createCourse({ tenantId: fixture.tenant.id, code: "OTHER", name: "Other", createdBy: admin });
  await assert.rejects(QuotaService.consumeChat(fixture.tenant.id, otherCourse.id, admin, id), reject("IDEMPOTENCY_CONFLICT"));
});

test("tenant and user caps are atomic and denial never increments either counter", async () => {
  const fixture = await chatFixture({ maxDailyChats: 3, maxDailyChatsPerUser: 1 });
  await fixture.consume();
  await assert.rejects(fixture.consume(), error => reject("QUOTA_USER_DAILY_CHAT_EXCEEDED", 429)(error) && (error as ServiceError).quota?.used === 1);
  const second = new mongoose.Types.ObjectId().toString(), third = new mongoose.Types.ObjectId().toString();
  for (const user of [second, third]) await MembershipService.addMember({ tenantId: fixture.tenant.id, userId: user, role: "tenant_admin", actorId: admin });
  const calls = [fixture.consume(randomUUID(), second), fixture.consume(randomUUID(), second), fixture.consume(randomUUID(), third), fixture.consume(randomUUID(), third)];
  const results = await Promise.allSettled(calls);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 2);
  assert.equal((await ChatDailyUsage.findOne({ tenantId: fixture.tenant._id, userId: null }))!.chatCount, 3);
  assert.equal(await QuotaRequest.countDocuments({ tenantId: fixture.tenant._id }), 3);
  await assert.rejects(fixture.consume(), reject("QUOTA_TENANT_DAILY_CHAT_EXCEEDED", 429));
});

test("zero tenant or user chat allowance disables new consumes", async () => {
  for (const quota of [{ maxDailyChats: 0 }, { maxDailyChatsPerUser: 0 }]) {
    const fixture = await chatFixture(quota);
    await assert.rejects(fixture.consume(), reject(quota.maxDailyChats === 0 ? "QUOTA_TENANT_DAILY_CHAT_EXCEEDED" : "QUOTA_USER_DAILY_CHAT_EXCEEDED", 429));
    assert.equal(await QuotaRequest.countDocuments({ tenantId: fixture.tenant._id }), 0);
    assert.equal(await ChatDailyUsage.countDocuments({ tenantId: fixture.tenant._id }), 0);
  }
});

test("first Vietnam-day use reconstructs retained legacy receipts instead of granting a fresh allowance", async () => {
  const fixture = await chatFixture({ maxDailyChats: 3 }); const now = new Date(), day = quotaDay(now);
  await legacyReceipt(fixture, day.start); await legacyReceipt(fixture, now);
  const accepted = await fixture.consume(); assert.ok(accepted.consumed); assert.equal(accepted.used, 3); assert.equal(accepted.userUsed, 3);
  await assert.rejects(fixture.consume(), reject("QUOTA_TENANT_DAILY_CHAT_EXCEEDED", 429));
  assert.equal(await QuotaRequest.countDocuments({ tenantId: fixture.tenant._id }), 3);
});

test("six-day old legacy replay stays idempotent and live revocation still denies it", async () => {
  const fixture = await chatFixture();
  const id = await legacyReceipt(fixture, new Date(Date.now() - 6 * 86400000), randomUUID().toUpperCase());
  await migrateChatQuota(mongoose.connection.db!, { apply: true, writersStopped: true });
  assert.equal((await fixture.consume(id)).consumed, false);
  assert.equal(await ChatDailyUsage.countDocuments({ tenantId: fixture.tenant._id }), 0);
  await Membership.updateOne({ tenantId: fixture.tenant._id, userId: admin }, { status: "revoked" });
  await assert.rejects(fixture.consume(id), reject("ACCESS_DENIED", 403));
});

test("receipt insertion failure rolls back counters, UTC projection, revision and audit", async () => {
  const fixture = await chatFixture(), before = await Tenant.findById(fixture.tenant._id).lean();
  await mongoose.connection.db!.command({ collMod: "quota_requests", validator: { $jsonSchema: { required: ["quota_test_reject"] } } });
  try { await assert.rejects(fixture.consume()); }
  finally { await mongoose.connection.db!.command({ collMod: "quota_requests", validator: {} }); }
  assert.equal(await ChatDailyUsage.countDocuments({ tenantId: fixture.tenant._id }), 0);
  assert.equal(await DailyUsage.countDocuments({ tenantId: fixture.tenant._id }), 0);
  assert.equal((await Tenant.findById(fixture.tenant._id))!.revision, before!.revision);
});

test("quota reductions cannot fall below tenant or largest-user consumption", async () => {
  const fixture = await chatFixture(); await fixture.consume(); await fixture.consume();
  await assert.rejects(TenantService.updateTenant(fixture.tenant.id, { quota: { maxDailyChats: 1 } }, admin), reject("QUOTA_TENANT_DAILY_CHAT_EXCEEDED"));
  await assert.rejects(TenantService.updateTenant(fixture.tenant.id, { quota: { maxDailyChatsPerUser: 1 } }, admin), reject("QUOTA_USER_DAILY_CHAT_EXCEEDED"));
  assert.equal((await Tenant.findById(fixture.tenant._id))!.quota.maxDailyChats, 100);
});

test("missing or wrong TTL/index readiness blocks consumption without auto-migrating", async () => {
  const fixture = await chatFixture();
  await QuotaRequest.collection.dropIndex(QUOTA_RETENTION_INDEX);
  await assert.rejects(fixture.consume(), reject("QUOTA_MIGRATION_REQUIRED", 503));
  await QuotaRequest.collection.createIndex({ createdAt: 1 }, { name: QUOTA_RETENTION_INDEX, expireAfterSeconds: 604801 });
  await assert.rejects(fixture.consume(), reject("QUOTA_MIGRATION_REQUIRED", 503));
  await assert.rejects(migrateChatQuota(mongoose.connection.db!, { apply: true, writersStopped: true }), reject("QUOTA_INDEX_MISMATCH"));
  await QuotaRequest.collection.dropIndex(QUOTA_RETENTION_INDEX);
  await migrateChatQuota(mongoose.connection.db!, { apply: true, writersStopped: true });
  assert.equal((await fixture.consume()).consumed, true);
});

test("migration dry-run is read-only and apply requires stopped writers", async () => {
  const db = mongoose.connection.getClient().db("quota_policy_dry_run_fixture");
  assert.equal((await migrateChatQuota(db)).ready, false);
  assert.equal((await db.listCollections().toArray()).length, 0);
  await assert.rejects(migrateChatQuota(db, { apply: true }), reject("QUOTA_WRITERS_MUST_STOP"));
  assert.equal((await db.listCollections().toArray()).length, 0);
  const applied = await migrateChatQuota(db, { apply: true, writersStopped: true });
  assert.equal(applied.ready, true); assert.equal(applied.retentionSeconds, 604800);
});

test("migration rejects case-colliding IDs before normalization or TTL creation", async () => {
  const db = mongoose.connection.getClient().db("quota_policy_collision_fixture"), tenantId = new mongoose.Types.ObjectId(), stamp = new Date(), id = randomUUID();
  await db.collection("quota_requests").insertMany([id, id.toUpperCase()].map(requestId => ({ tenantId, courseId: new mongoose.Types.ObjectId(), userId: new mongoose.Types.ObjectId(), requestId, date: stamp.toISOString().slice(0, 10), createdAt: stamp })));
  await db.collection("daily_usage").insertOne({ tenantId, date: stamp.toISOString().slice(0, 10), chatCount: 2 });
  await assert.rejects(migrateChatQuota(db, { apply: true, writersStopped: true }), reject("IDEMPOTENCY_CONFLICT"));
  assert.equal((await db.collection("quota_requests").listIndexes().toArray()).some(index => index.expireAfterSeconds !== undefined), false);
  assert.ok(await db.collection("quota_requests").findOne({ requestId: id.toUpperCase() }));
});

test("history proves BOTH UTC buckets and rejects date/count disagreement", async () => {
  const db = mongoose.connection.getClient().db("quota_policy_history_fixture"), tenantId = new mongoose.Types.ObjectId();
  const now = new Date("2026-12-18T12:00:00Z"), stamps = [new Date("2026-12-17T18:00:00Z"), new Date("2026-12-18T11:00:00Z")];
  for (const stamp of stamps) {
    await db.collection("quota_requests").insertOne({ tenantId, courseId: new mongoose.Types.ObjectId(), userId: new mongoose.Types.ObjectId(), requestId: randomUUID(), date: stamp.toISOString().slice(0, 10), createdAt: stamp });
    await db.collection("daily_usage").insertOne({ tenantId, date: stamp.toISOString().slice(0, 10), chatCount: 1 });
  }
  assert.equal((await verifyQuotaHistory(String(tenantId), now, undefined, db)).date, "2026-12-18");
  for (const date of ["2026-12-17", "2026-12-18"]) {
    for (const count of [0, 2]) {
      await db.collection("daily_usage").updateOne({ tenantId, date }, { $set: { chatCount: count } });
      await assert.rejects(verifyQuotaHistory(String(tenantId), now, undefined, db), reject("QUOTA_HISTORY_INCOMPLETE", 503));
    }
    await db.collection("daily_usage").updateOne({ tenantId, date }, { $set: { chatCount: 1 } });
  }
  await db.collection("quota_requests").updateOne({ tenantId, date: "2026-12-17" }, { $set: { date: "2026-12-18" } });
  await assert.rejects(verifyQuotaHistory(String(tenantId), now, undefined, db), reject("QUOTA_HISTORY_INCOMPLETE", 503));
});

test("raw malformed counters fail closed and migration refuses current-day drift", async () => {
  const fixture = await chatFixture(); await fixture.consume();
  await ChatDailyUsage.collection.updateOne({ tenantId: fixture.tenant._id, userId: null }, { $set: { chatCount: "1" as any } });
  try {
    await assert.rejects(fixture.consume(), reject("QUOTA_HISTORY_INCOMPLETE", 503));
    await assert.rejects(migrateChatQuota(mongoose.connection.db!), reject("QUOTA_HISTORY_INCOMPLETE", 503));
  } finally { await ChatDailyUsage.collection.updateOne({ tenantId: fixture.tenant._id, userId: null }, { $set: { chatCount: 1 } }); }
  const id = await fixture.consume();
  await QuotaRequest.collection.updateOne({ tenantId: fixture.tenant._id, requestId: id.requestId }, { $set: { "result.remaining": 99 } });
  await assert.rejects(fixture.consume(id.requestId), reject("QUOTA_HISTORY_INCOMPLETE", 503));
});

test("CLI dry-run uses the selected fixture database and creates no namespaces", async () => {
  const name = "quota_policy_cli_fixture", db = mongoose.connection.getClient().db(name);
  const result = await promisify(execFile)(process.execPath, ["--import", "tsx", "scripts/tenant-chat-quota-migrate.mjs", "--dry-run"],
    { env: { ...process.env, TENANT_QUOTA_MIGRATION_URI: replica.getUri(name) } });
  const output = JSON.parse(result.stdout);
  assert.equal(output.code, "success"); assert.equal(output.applied, false); assert.equal(output.ready, false);
  assert.equal((await db.listCollections().toArray()).length, 0);
  assert.ok(!result.stdout.includes("mongodb://"));
});

test("an extra receipt TTL is rejected even when the approved createdAt TTL exists", async () => {
  const fixture = await chatFixture();
  await QuotaRequest.collection.createIndex({ updatedAt: 1 }, { name: "unsafe_other_ttl", expireAfterSeconds: 604801 });
  try {
    await assert.rejects(fixture.consume(), reject("QUOTA_MIGRATION_REQUIRED", 503));
    await assert.rejects(migrateChatQuota(mongoose.connection.db!), reject("QUOTA_INDEX_MISMATCH"));
  } finally { await QuotaRequest.collection.dropIndex("unsafe_other_ttl"); }
  assert.equal((await fixture.consume()).consumed, true);
});

test("equivalent valid indexes under alternate names are adopted idempotently", async () => {
  const db = mongoose.connection.getClient().db("quota_policy_alternate_indexes_fixture");
  await db.collection("quota_requests").createIndex({ tenantId: 1, requestId: 1 }, { unique: true, name: "other_request_identity" });
  await db.collection("quota_requests").createIndex({ createdAt: 1 }, { expireAfterSeconds: 604800, name: "other_retention" });
  await db.collection("chat_quota_daily").createIndex({ tenantId: 1, date: 1, userId: 1 }, { unique: true, name: "other_daily_identity" });
  await db.collection("daily_usage").createIndex({ tenantId: 1, date: 1 }, { unique: true, name: "other_utc_identity" });
  for (let retry = 0; retry < 2; retry++) assert.equal((await migrateChatQuota(db, { apply: true, writersStopped: true })).ready, true);
  const restarted = await mongoose.createConnection(replica.getUri("quota_policy_alternate_indexes_fixture")).asPromise();
  try {
    for (const model of [DailyUsage, QuotaRequest, ChatDailyUsage]) {
      const initialized = restarted.model(model.modelName, model.schema.clone(), model.collection.collectionName);
      await initialized.init();
    }
  } finally { await restarted.close(); }
  const names = (await db.collection("quota_requests").listIndexes().toArray()).map(index => index.name);
  assert.ok(names.includes("other_retention")); assert.ok(!names.includes(QUOTA_RETENTION_INDEX));
});

test("non-simple collection or identity-index collation cannot activate exact quota identities", async () => {
  const db = mongoose.connection.getClient().db("quota_policy_collation_fixture");
  await db.createCollection("quota_requests", { collation: { locale: "en", strength: 2 } });
  await assert.rejects(migrateChatQuota(db, { apply: true, writersStopped: true }), reject("QUOTA_INDEX_MISMATCH"));
  const other = mongoose.connection.getClient().db("quota_policy_index_collation_fixture");
  await other.collection("quota_requests").createIndex({ tenantId: 1, requestId: 1 }, { unique: true, collation: { locale: "en", strength: 2 } });
  await assert.rejects(migrateChatQuota(other, { apply: true, writersStopped: true }), reject("QUOTA_INDEX_MISMATCH"));
});
