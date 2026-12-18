import assert from "node:assert/strict";
import { before, after, test } from "node:test";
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
