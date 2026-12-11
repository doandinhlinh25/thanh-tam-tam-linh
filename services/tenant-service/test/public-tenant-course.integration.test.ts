import assert from "node:assert/strict";
import { test, before, after } from "node:test";
import { once } from "node:events";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import express from "express";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import Tenant from "../models/tenant.model";
import Membership from "../models/tenant-membership.model";
import Course from "../models/course.model";
import CourseEnrollment from "../models/course-enrollment.model";
import LecturerAssignment from "../models/lecturer-assignment.model";
import { CourseService } from "../services/course.service";
import { PublicTenantCourseRepository } from "../repositories/public-tenant-course.repository";
import { PublicReadBudget } from "../helpers/public-tenant-course.helper";
import { parsePublicReadRequest } from "../dto/request/public-tenant-course.request";
import { PublicTenantCourseService } from "../services/public-tenant-course.service";
import { createPublicTenantCourseRouter } from "../routes/public-tenant-course.route";
import { publicTenantCourseController } from "../controllers/public-tenant-course.controller";
import { ServiceError } from "../helpers/error.helper";
import type { AccountIdentity } from "../interfaces/request.interface";

const root = resolve(".test-data");
let directory: string | undefined;
let mongo: MongoMemoryReplSet | undefined;
let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
let base: string;
const actor = new mongoose.Types.ObjectId();
const tenant = new mongoose.Types.ObjectId();
const hidden = new mongoose.Types.ObjectId();
const roles = { student: actor, lecturer: new mongoose.Types.ObjectId(), tenant_owner: new mongoose.Types.ObjectId(), tenant_admin: new mongoose.Types.ObjectId() };
const courses = Object.fromEntries(["active", "draft", "archived", "unassigned"].map((name) => [name, new mongoose.Types.ObjectId()]));
const identity: AccountIdentity = { id: String(actor), fullName: "Test", email: "test@example.test", platformRole: "user",
  tokenId: "a".repeat(43), csrfHash: "b".repeat(64) };
const authDouble = async (cookie: string) => {
  if (!cookie) throw new ServiceError("No session", 401, "SESSION_INVALID");
  return identity;
};
const service = new PublicTenantCourseService(authDouble);
async function read(operation: "tenantList" | "tenantDetail", segments: string[] = [], query = "") {
  const budget = new PublicReadBudget();
  try { return await PublicTenantCourseRepository.read(parsePublicReadRequest(operation, "/?" + query, segments), String(actor), budget); }
  finally { budget.close(); }
}
before(async () => {
  await mkdir(root, { recursive: true });
  directory = await mkdtemp(join(root, "public-tenant-db-"));
  mongo = await MongoMemoryReplSet.create({ binary: { version: "7.0.24" },
    instanceOpts: [{ dbPath: directory, args: ["--wiredTigerCacheSizeGB", "0.25"] }],
    replSet: { count: 1, storageEngine: "wiredTiger" } });
  await mongoose.connect(mongo.getUri("public_tenant_test"));
  await Promise.all([Tenant.init(), Membership.init(), Course.init(), CourseEnrollment.init(), LecturerAssignment.init()]);
  await Tenant.create([{ _id: tenant, name: "A", code: "a" }, { _id: hidden, name: "Hidden", code: "hidden", status: "suspended" }]);
  await Membership.create([{ tenantId: tenant, userId: actor, role: "student" }, { tenantId: hidden, userId: actor, role: "tenant_owner" }]);
  await Membership.create(Object.entries(roles).filter(([role]) => role !== "student").map(([role, userId]) => ({ tenantId: tenant, userId, role })));
  await Course.create(Object.entries(courses).map(([status, _id]) => ({ _id, tenantId: tenant, code: status.toUpperCase(),
    name: status === "active" ? "Literal [CS]" : status, status: status === "unassigned" ? "active" : status,
    createdAt: new Date("2026-12-11T00:00:00Z") })));
  for (const courseId of [courses.active, courses.draft, courses.archived]) {
    await LecturerAssignment.create({ tenantId: tenant, courseId, userId: roles.lecturer });
    await CourseEnrollment.create({ tenantId: tenant, courseId, userId: actor });
  }
  const app = express();
  app.use(createPublicTenantCourseRouter(publicTenantCourseController(service), ["https://allowed.example"]));
  app.use((_req, res) => res.status(404).json({ code: "legacy" }));
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = "http://127.0.0.1:" + (server.address() as { port: number }).port;
}, { timeout: 90000 });
after(async () => {
  if (server) await new Promise<void>((done) => server!.close(() => done()));
  await mongoose.disconnect();
  await mongo?.stop();
  if (directory) {
    assert.ok(resolve(directory).startsWith(root + sep));
    await rm(directory, { recursive: true, force: true });
  }
});
test("tenant snapshots filter active scope and page after membership; no raw storage fields", async () => {
  const list = await read("tenantList");
  assert.equal(list.total, 1); assert.equal(String(list.rows[0]._id), String(tenant));
  assert.equal(list.rows[0].role, "student"); assert.equal(list.rows[0].quota, undefined);
  assert.equal((await read("tenantList", [], "page=2&limit=1")).rows.length, 0);
  await assert.rejects(read("tenantDetail", [String(hidden)]), { code: "RESOURCE_NOT_FOUND" });
  const budget = new PublicReadBudget();
  try {
    const empty = await PublicTenantCourseRepository.read(parsePublicReadRequest("tenantList", "/", []), String(new mongoose.Types.ObjectId()), budget);
    assert.equal(empty.total, 0); assert.deepEqual(empty.rows, []);
  } finally { budget.close(); }
});
test("real router on Mongo preserves authentication ordering, HEAD and legacy route isolation (Auth double)", async () => {
  const anon = await fetch(base + "/api/v1/tenants?limit=-1");
  assert.equal(anon.status, 401);
  const response = await fetch(base + "/api/v1/tenants", { headers: { Cookie: "fixture=only" } });
  const body = await response.json() as any;
  assert.equal(body.data.tenants[0].id, String(tenant));
  assert.deepEqual(Object.keys(body.data.tenants[0]).sort(), ["id", "name", "code", "description", "status", "role", "createdAt", "updatedAt"].sort());
  const head = await fetch(base + "/api/v1/tenants", { method: "HEAD", headers: { Cookie: "fixture=only" } });
  assert.equal(head.status, 200); assert.equal(await head.text(), "");
  const scoped = await fetch(base + "/api/v1/tenants/" + hidden, { headers: { Cookie: "fixture=only" } });
  assert.equal(scoped.status, 404); assert.equal((await scoped.json() as any).error.errorCode, "RESOURCE_NOT_FOUND");
  assert.deepEqual(await (await fetch(base + "/api/v1/tenants/" + tenant + "/dashboard")).json(), { code: "legacy" });
});

test("course list/detail queries match existing course:read policy for all roles and statuses", async () => {
  for (const [role, userId] of Object.entries(roles)) {
    const budget = new PublicReadBudget();
    try {
      const list = await PublicTenantCourseRepository.read(parsePublicReadRequest("courseList", "/", [String(tenant)]), String(userId), budget);
      const expected: string[] = [];
      for (const courseId of Object.values(courses)) {
        const allowed = await CourseService.canAccessCourse(String(tenant), String(courseId), String(userId));
        if (allowed) expected.push(String(courseId));
        const request = parsePublicReadRequest("courseDetail", "/", [String(tenant), String(courseId)]);
        if (allowed) assert.equal((await PublicTenantCourseRepository.read(request, String(userId), budget)).rows.length, 1);
        else await assert.rejects(PublicTenantCourseRepository.read(request, String(userId), budget), { code: "RESOURCE_NOT_FOUND" });
      }
      assert.deepEqual(list.rows.map((row) => String(row._id)).sort(), expected.sort(), role);
      assert.equal(list.total, expected.length);
    } finally { budget.close(); }
  }
});

test("course search/status intersect rights and totals/order are calculated before pagination", async () => {
  const budget = new PublicReadBudget();
  const query = (text: string, userId = actor) => PublicTenantCourseRepository.read(
    parsePublicReadRequest("courseList", "/?" + text, [String(tenant)]), String(userId), budget);
  try {
    assert.equal((await query("status=archived")).total, 0);
    assert.equal((await query("search=%5BCS%5D")).total, 1);
    assert.equal((await query("search=.*")).total, 0);
    const full = await query("", roles.tenant_owner);
    assert.deepEqual(full.rows.map((row) => String(row._id)), Object.values(courses).map(String).sort().reverse());
    const second = await query("page=2&limit=1", roles.tenant_owner);
    assert.equal(second.total, 4); assert.equal(String(second.rows[0]._id), String(full.rows[1]._id));
    assert.equal((await query("page=100&limit=1", roles.tenant_owner)).rows.length, 0);
    await assert.rejects(PublicTenantCourseRepository.read(parsePublicReadRequest("courseDetail", "/", [String(hidden), String(courses.active)]), String(actor), budget), { code: "RESOURCE_NOT_FOUND" });
  } finally { budget.close(); }
});
