import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { migrateChatQuota } from "../services/tenant-service/helpers/quota-migration.helper";
import { quotaDay } from "../services/tenant-service/helpers/quota-period.helper";
import { createServer } from "node:http";
import { spawn, ChildProcess } from "node:child_process";
import { once } from "node:events";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { writeFile, mkdir } from "node:fs/promises";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";

const origin = "http://localhost:3000";
const key = "operations-auth-tenant-fixture-key-32-characters";
const docKey = "operations-document-fixture-key-32-characters";
const chatKey = "operations-chat-fixture-key-32-characters";
const docReporting = "operations-document-reporting-key-32-characters";
const chatReporting = "operations-chat-reporting-key-32-characters";
const password = "Operations-test-password-2026!";
const children: ChildProcess[] = [];
const logs: string[] = [];
const ids: Record<string, string> = {};
let mongo: MongoMemoryReplSet, authDb: mongoose.Connection, tenantDb: mongoose.Connection;
let authUrl: string, tenantUrl: string;
let owner: any, student: any;
let documentAvailable = true;
const bind = async (server: ReturnType<typeof createServer>) => {
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  return "http://127.0.0.1:" + (server.address() as any).port;
};
const request = async (base: string, path: string, body?: unknown, session?: any, headers: Record<string, string> = {}, method = body === undefined ? "GET" : "POST") => {
  const response = await fetch(base + path, { method, headers: { Origin: origin, "Content-Type": "application/json",
    ...(session?.cookie ? { Cookie: session.cookie } : {}), ...(session?.csrfToken ? { "X-CSRF-Token": session.csrfToken } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, body: await response.json() as any,
    cookie: response.headers.get("set-cookie")?.split(";")[0] };
};

const summary = (kind: "document" | "chat") => createServer(async (req, res) => {
  if (kind === "document" && !documentAvailable) { res.writeHead(503).end(); return; }
  const chunks = []; for await (const chunk of req) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks).toString());
  const scope = await request(tenantUrl, "/internal/reporting/authorize", { tenantId: body.tenantId,
    action: kind === "document" ? "document:read" : "feedback:read" }, undefined,
    { Authorization: "Bearer " + (kind === "document" ? docKey : chatKey), "x-actor-delegation": req.headers["x-actor-delegation"] as string });
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({ code: "success", data: { scopeFingerprint: scope.body.data.scopeFingerprint,
    total: scope.body.data.courses.length, asOf: new Date().toISOString(),
    ...(kind === "document" ? { byStatus: { pending: 0, processing: 0, completed: scope.body.data.courses.length, failed: 0 }, recentDocuments: [] }
      : { positive: scope.body.data.courses.length, negative: 0, positiveRate: 1 }) } }));
});
const docServer = summary("document"), chatServer = summary("chat");

async function service(name: string, uri: string, overrides: Record<string, string>) {
  const temporary = createServer(); const url = await bind(temporary);
  await new Promise<void>((done) => temporary.close(() => done()));
  const child = spawn(process.execPath, ["--import", "tsx", "index.ts"], {
    cwd: resolve("services", name), windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NODE_ENV: "test", PORT: new URL(url).port, MONGODB_URI: uri,
      ALLOWED_ORIGINS: origin, APP_URL: origin, AUTH_TENANT_TOKEN: key, DOCUMENT_SERVICE_TOKEN: docKey, CHAT_SERVICE_TOKEN: chatKey,
      JWT_SECRET: "operations-jwt-fixture-secret-32-characters", AUTH_MFA_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
      AUTH_MFA_KEY_ID: "operations-test", AUTH_MFA_ISSUER: "Operations test", MANAGEMENT_ACTOR_ENABLED: "true",
      CHAT_REPORTING_TOKEN: chatReporting, DOCUMENT_REPORTING_TOKEN: docReporting, DASHBOARD_ENABLED: "true",
      SUPER_ADMIN_ID: "", SUPER_ADMIN_EMAIL: "", SUPER_ADMIN_PASSWORD: "", ...overrides }
  });
  children.push(child);
  child.stdout?.on("data", (value) => logs.push(String(value)));
  child.stderr?.on("data", (value) => logs.push(String(value)));
  for (let count = 0; count < 150; count++) {
    if (child.exitCode !== null) throw new Error(name + " failed to start");
    try { if ((await fetch(url + "/health/ready")).ok) return url; } catch {}
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(name + " readiness timed out");
}

before(async () => {
  await mkdir(resolve(".test-data"), { recursive: true });
  mongo = await MongoMemoryReplSet.create({ binary: { version: "7.0.24" }, replSet: { name: "rs0", count: 1, storageEngine: "wiredTiger" } });
  authDb = await mongoose.createConnection(mongo.getUri("operations_auth")).asPromise();
  tenantDb = await mongoose.createConnection(mongo.getUri("operations_tenant")).asPromise();
  const bcrypt = createRequire(resolve("services/auth-service/package.json"))("bcryptjs");
  for (const role of ["owner", "admin", "student", "lecturer", "outsider"]) {
    ids[role] = new mongoose.Types.ObjectId().toString();
    await authDb.collection("accounts-admin").insertOne({ _id: new mongoose.Types.ObjectId(ids[role]), fullName: role,
      email: role + "@operations.example.com", password: await bcrypt.hash(password, 10), platformRole: "user", status: "active", deleted: false, authVersion: 0 });
  }
  ids.tenant = new mongoose.Types.ObjectId().toString(); ids.course = new mongoose.Types.ObjectId().toString(); ids.hidden = new mongoose.Types.ObjectId().toString();
  await tenantDb.collection("tenants").insertOne({ _id: new mongoose.Types.ObjectId(ids.tenant), name: "Operations", code: "operations", status: "active", deleted: false,
    quota: { maxUsers: 50, maxCourses: 10, maxStorageMB: 500, maxDailyChats: 100 } });
  for (const role of ["owner", "admin", "student", "lecturer"]) await tenantDb.collection("tenant_memberships").insertOne({
    tenantId: new mongoose.Types.ObjectId(ids.tenant), userId: new mongoose.Types.ObjectId(ids[role]),
    role: role === "owner" ? "tenant_owner" : role === "admin" ? "tenant_admin" : role, status: "active", deleted: false });
  for (const course of ["course", "hidden"]) await tenantDb.collection("courses").insertOne({ _id: new mongoose.Types.ObjectId(ids[course]),
    tenantId: new mongoose.Types.ObjectId(ids.tenant), name: course, code: course.toUpperCase(), status: "active", deleted: false });
  await tenantDb.collection("lecturer_assignments").insertOne({ tenantId: new mongoose.Types.ObjectId(ids.tenant), courseId: new mongoose.Types.ObjectId(ids.course), userId: new mongoose.Types.ObjectId(ids.lecturer) });
  authUrl = await service("auth-service", mongo.getUri("operations_auth"), {});
  const documentUrl = await bind(docServer), chatUrl = await bind(chatServer);
  await migrateChatQuota(tenantDb.db!, { apply: true, writersStopped: true });
  tenantUrl = await service("tenant-service", mongo.getUri("operations_tenant"), { AUTH_SERVICE_URL: authUrl, DOCUMENT_SERVICE_URL: documentUrl, CHAT_SERVICE_URL: chatUrl, ACTIVITY_AUDIT_ENABLED: "true" });
  for (const role of ["owner", "student"]) {
    const signed = await request(authUrl, "/api/v1/auth/login", { email: role + "@operations.example.com", password });
    assert.equal(signed.status, 200);
    const session = { cookie: signed.cookie, csrfToken: signed.body.csrfToken };
    if (role === "owner") owner = session; else student = session;
  }
}, { timeout: 90000 });

after(async () => {
  await Promise.all(children.map(async (child) => { if (child.exitCode !== null) return; const exited = once(child, "exit"); child.kill(); await exited; }));
  for (const server of [docServer, chatServer]) if (server.listening) await new Promise<void>((done) => server.close(() => done()));
  await authDb?.close(); await tenantDb?.close(); await mongo?.stop();
});

test("reporting policy rejects student reviews, untrusted actor IDs and service spoofing", async () => {
  const body = { tenantId: ids.tenant, action: "feedback:read" };
  assert.equal((await request(tenantUrl, "/internal/reporting/authorize", body, owner, { Authorization: "Bearer wrong" })).status, 401);
  assert.equal((await request(tenantUrl, "/internal/reporting/authorize", { ...body, actorId: ids.owner }, owner, { Authorization: "Bearer " + chatKey })).status, 400);
  assert.equal((await request(tenantUrl, "/internal/reporting/authorize", body, student, { Authorization: "Bearer " + chatKey })).status, 403);
  const allowed = await request(tenantUrl, "/internal/reporting/authorize", body, owner, { Authorization: "Bearer " + chatKey });
  assert.equal(allowed.status, 200); assert.equal(allowed.body.data.courses.length, 2);
  const adminLogin = await request(authUrl, "/api/v1/auth/login", { email: "admin@operations.example.com", password });
  assert.equal(adminLogin.status, 200);
  const adminScope = await request(tenantUrl, "/internal/reporting/authorize", body,
    { cookie: adminLogin.cookie }, { Authorization: "Bearer " + chatKey });
  assert.equal(adminScope.status, 200); assert.equal(adminScope.body.data.role, "tenant_admin");
  assert.equal(adminScope.body.data.courses.length, 2);
  const signed = await request(authUrl, "/api/v1/auth/login", { email: "lecturer@operations.example.com", password });
  const lecturer = { cookie: signed.cookie, csrfToken: signed.body.csrfToken };
  const assigned = await request(tenantUrl, "/internal/reporting/authorize", body, lecturer, { Authorization: "Bearer " + chatKey });
  assert.equal(assigned.status, 200); assert.deepEqual(assigned.body.data.courses.map((item: any) => item.id), [ids.course]);
  assert.equal((await request(tenantUrl, "/internal/reporting/authorize", { ...body, courseId: ids.hidden }, lecturer,
    { Authorization: "Bearer " + chatKey })).status, 404);
  const documents = { tenantId: ids.tenant, action: "document:read" };
  const readable = await request(tenantUrl, "/internal/reporting/authorize", documents, lecturer, { Authorization: "Bearer " + docKey });
  assert.equal(readable.status, 200); assert.deepEqual(readable.body.data.courses.map((item: any) => item.id), [ids.course]);
  assert.equal((await request(tenantUrl, "/internal/reporting/authorize", { ...documents, courseId: ids.hidden }, lecturer,
    { Authorization: "Bearer " + docKey })).status, 404);
  const retry = { tenantId: ids.tenant, courseId: ids.course, action: "document:upload" };
  const documentHeaders = { Authorization: "Bearer " + docKey };
  assert.equal((await request(tenantUrl, "/internal/reporting/authorize", retry, owner, documentHeaders)).status, 200);
  assert.equal((await request(tenantUrl, "/internal/reporting/authorize", retry, owner, { ...documentHeaders, "X-CSRF-Token": "" })).status, 403);
  assert.equal((await request(tenantUrl, "/internal/reporting/authorize", retry, owner, { ...documentHeaders, Origin: "https://untrusted.example" })).status, 403);
  assert.equal((await request(tenantUrl, "/internal/reporting/authorize", retry, student, documentHeaders)).status, 404);
  const assignmentSelector = { userId: new mongoose.Types.ObjectId(ids.lecturer), courseId: new mongoose.Types.ObjectId(ids.course) };
  const assignment = await tenantDb.collection("lecturer_assignments").findOne(assignmentSelector);
  assert.ok(assignment);
  await tenantDb.collection("lecturer_assignments").deleteOne(assignmentSelector);
  try {
    assert.equal((await request(tenantUrl, "/internal/reporting/authorize", { ...body, courseId: ids.course }, lecturer,
      { Authorization: "Bearer " + chatKey })).status, 404);
  } finally { await tenantDb.collection("lecturer_assignments").insertOne(assignment); }
});

test("personal library context trusts Auth identity and current membership, preserves Chat credential boundary", async () => {
  const route = "/internal/authorization/personal-documents";
  const body = { tenantId: ids.tenant }, headers = { Authorization: "Bearer " + docKey };
  const context = await request(tenantUrl, route, body, student, headers);
  assert.equal(context.status, 200); assert.equal(context.body.data.userId, ids.student);
  assert.equal(context.body.data.csrfVerified, true); assert.equal(context.body.data.courseId, null);
  assert.equal((await request(tenantUrl, route, { ...body, ownerUserId: ids.owner }, student, headers)).status, 400);
  assert.equal((await request(tenantUrl, route, body, student, { Authorization: "Bearer " + chatKey })).status, 401);
  assert.equal((await request(tenantUrl, "/internal/authorization/context", body, student, headers)).status, 401);
  assert.equal((await request(tenantUrl, route, body, student, { ...headers, "X-CSRF-Token": "wrong" })).status, 403);
  assert.equal((await request(tenantUrl, route, { ...body, courseId: ids.course }, owner, headers)).status, 200);
  assert.equal((await request(tenantUrl, route, { ...body, courseId: ids.course }, student, headers)).status, 404);
  const enrollment = await tenantDb.collection("course_enrollments").insertOne({ tenantId: new mongoose.Types.ObjectId(ids.tenant),
    userId: new mongoose.Types.ObjectId(ids.student), courseId: new mongoose.Types.ObjectId(ids.course), status: "active" });
  try {
    const tagged = await request(tenantUrl, route, { ...body, courseId: ids.course }, student, headers);
    assert.equal(tagged.status, 200); assert.equal(tagged.body.data.courseId, ids.course);
  } finally { await tenantDb.collection("course_enrollments").deleteOne({ _id: enrollment.insertedId }); }
  const selector = { tenantId: new mongoose.Types.ObjectId(ids.tenant), userId: new mongoose.Types.ObjectId(ids.student) };
  await tenantDb.collection("tenant_memberships").updateOne(selector, { $set: { status: "inactive" } });
  try { assert.equal((await request(tenantUrl, route, body, student, headers)).status, 403); }
  finally { await tenantDb.collection("tenant_memberships").updateOne(selector, { $set: { status: "active" } }); }
});

test("dashboard composes scope-bound adapters, uses null on outage and does not expose evaluation mocks", async () => {
  const full = await request(tenantUrl, "/api/v1/tenants/" + ids.tenant + "/dashboard", undefined, owner);
  assert.equal(full.status, 200); assert.equal(full.body.data.courses, 2); assert.equal(full.body.data.partial, false);
  assert.equal(full.body.data.evaluation.values, null);
  documentAvailable = false;
  try {
    const partial = await request(tenantUrl, "/api/v1/tenants/" + ids.tenant + "/dashboard", undefined, owner);
    assert.equal(partial.status, 200); assert.equal(partial.body.data.partial, true); assert.equal(partial.body.data.documents.values, null);
    assert.equal(partial.body.data.feedback.available, true);
  } finally { documentAvailable = true; }
});

test("management reference checks live session and membership, never accepts ad1 chat delegation by shape alone", async () => {
  const signed = await request(authUrl, "/api/v1/auth/login", { email: "owner@operations.example.com", password });
  const session = { cookie: signed.cookie, csrfToken: signed.body.csrfToken };
  const issued = await request(authUrl, "/internal/management-actors/issue", { tenantId: ids.tenant }, session, { Authorization: "Bearer " + key });
  assert.equal(issued.status, 200);
  const introspection = { tenantId: ids.tenant, actorDelegation: issued.body.data.actorDelegation };
  for (const credential of [key, chatReporting, docReporting]) {
    const result = await request(authUrl, "/internal/management-actors/introspect", introspection,
      undefined, { Authorization: "Bearer " + credential });
    assert.equal(result.status, 200); assert.equal(result.body.data.actorId, ids.owner);
  }
  for (const credential of [chatReporting, docReporting, "wrong-service-key"]) {
    for (const path of ["/internal/management-actors/issue", "/internal/management-actors/revoke",
      "/internal/auth/introspect", "/internal/account/lookup", "/internal/account/provision"]) {
      const denied = await request(authUrl, path, introspection, session, { Authorization: "Bearer " + credential });
      assert.equal(denied.status, 401); assert.equal(denied.body.reasonCode, "SERVICE_CREDENTIAL_INVALID");
    }
  }
  const headers = { Authorization: "Bearer " + chatKey, "x-actor-delegation": issued.body.data.actorDelegation };
  const body = { tenantId: ids.tenant, action: "feedback:read" };
  assert.equal((await request(tenantUrl, "/internal/reporting/authorize", body, undefined, headers)).status, 200);
  const membership = { tenantId: new mongoose.Types.ObjectId(ids.tenant), userId: new mongoose.Types.ObjectId(ids.owner) };
  await tenantDb.collection("tenant_memberships").updateOne(membership, { $set: { status: "inactive" } });
  try {
    assert.equal((await request(tenantUrl, "/internal/reporting/authorize", body, undefined, headers)).status, 403);
  } finally {
    await tenantDb.collection("tenant_memberships").updateOne(membership, { $set: { status: "active" } });
  }
  assert.equal((await request(tenantUrl, "/internal/reporting/authorize", body, undefined, headers)).status, 200);
  const wrong = await request(authUrl, "/internal/management-actors/introspect", { tenantId: ids.tenant, actorDelegation: "ad1_" + "a".repeat(43) }, undefined, { Authorization: "Bearer " + key });
  assert.equal(wrong.status, 401);
  await request(authUrl, "/api/v1/auth/logout", {}, session);
  for (const credential of [key, chatReporting, docReporting]) {
    const expired = await request(authUrl, "/internal/management-actors/introspect", introspection,
      undefined, { Authorization: "Bearer " + credential });
    assert.equal(expired.status, 401); assert.equal(expired.body.reasonCode, "SESSION_INVALID");
  }
  assert.equal((await request(tenantUrl, "/internal/reporting/authorize", body, undefined, headers)).status, 401);
});

test("evaluation management reuses active course scope and enforces service/CSRF boundaries", async () => {
  const endpoint = "/internal/reporting/authorize";
  const headers = { Authorization: "Bearer " + chatKey };
  const selected = { tenantId: ids.tenant, courseId: ids.course };
  for (const action of ["evaluation:read", "evaluation:write"]) {
    const payload = { ...selected, action };
    assert.equal((await request(tenantUrl, endpoint, payload, owner, headers)).status, 200);
    assert.equal((await request(tenantUrl, endpoint, payload, student, headers)).status, 403);
    assert.equal((await request(tenantUrl, endpoint, payload, owner, { Authorization: "Bearer " + docKey })).status, 403);
    assert.equal((await request(tenantUrl, endpoint, { ...payload, actorId: ids.owner }, owner, headers)).status, 400);
  }
  const write = { ...selected, action: "evaluation:write" };
  assert.equal((await request(tenantUrl, endpoint, write, owner, { ...headers, "X-CSRF-Token": "" })).status, 403);
  assert.equal((await request(tenantUrl, endpoint, write, owner, { ...headers, Origin: "https://wrong.example" })).status, 403);
  const signed = await request(authUrl, "/api/v1/auth/login", { email: "lecturer@operations.example.com", password });
  const lecturer = { cookie: signed.cookie, csrfToken: signed.body.csrfToken };
  assert.equal((await request(tenantUrl, endpoint, write, lecturer, headers)).status, 200);
  assert.equal((await request(tenantUrl, endpoint, { ...write, courseId: ids.hidden }, lecturer, headers)).status, 404);
  const selector = { userId: new mongoose.Types.ObjectId(ids.lecturer), courseId: new mongoose.Types.ObjectId(ids.course) };
  const assignment = await tenantDb.collection("lecturer_assignments").findOne(selector);
  assert.ok(assignment);
  await tenantDb.collection("lecturer_assignments").deleteOne(selector);
  try {
    assert.equal((await request(tenantUrl, endpoint, write, lecturer, headers)).status, 404);
  } finally { await tenantDb.collection("lecturer_assignments").insertOne(assignment); }
});

test("version purge reuses live course delete authority, Document caller and CSRF", async () => {
  const endpoint = "/internal/reporting/authorize";
  const body = { tenantId: ids.tenant, courseId: ids.course, action: "document:delete" };
  const headers = { Authorization: "Bearer " + docKey };
  const allowed = await request(tenantUrl, endpoint, body, owner, headers);
  assert.equal(allowed.status, 200); assert.equal(allowed.body.data.action, "document:delete");
  assert.equal((await request(tenantUrl, endpoint, body, student, headers)).status, 404);
  assert.equal((await request(tenantUrl, endpoint, body, owner, { Authorization: "Bearer " + chatKey })).status, 403);
  assert.equal((await request(tenantUrl, endpoint, body, owner, { ...headers, "X-CSRF-Token": "" })).status, 403);
  assert.equal((await request(tenantUrl, endpoint, body, owner, { ...headers, Origin: "https://wrong.example" })).status, 403);
  assert.equal((await request(tenantUrl, endpoint, { ...body, actorId: ids.owner }, owner, headers)).status, 400);
  const signed = await request(authUrl, "/api/v1/auth/login", { email: "lecturer@operations.example.com", password });
  const lecturer = { cookie: signed.cookie, csrfToken: signed.body.csrfToken };
  assert.equal((await request(tenantUrl, endpoint, body, lecturer, headers)).status, 200);
  assert.equal((await request(tenantUrl, endpoint, { ...body, courseId: ids.hidden }, lecturer, headers)).status, 404);
});

test("course deletion authorization preserves assigned lecturer, archived managers and live session guards", async () => {
  const endpoint = "/internal/reporting/authorize";
  const body = { tenantId: ids.tenant, courseId: ids.course, action: "document:delete" };
  const headers = { Authorization: "Bearer " + docKey };
  const sessions: Record<string, { cookie?: string; csrfToken?: string }> = { owner, student };
  for (const role of ["admin", "lecturer"]) {
    const login = await request(authUrl, "/api/v1/auth/login", { email: role + "@operations.example.com", password });
    assert.equal(login.status, 200);
    sessions[role] = { cookie: login.cookie, csrfToken: login.body.csrfToken };
  }
  for (const role of ["owner", "admin", "lecturer"]) assert.equal((await request(tenantUrl, endpoint, body, sessions[role], headers)).status, 200);
  assert.equal((await request(tenantUrl, endpoint, body, student, headers)).status, 404);
  assert.equal((await request(tenantUrl, endpoint, { ...body, courseId: ids.hidden }, sessions.lecturer, headers)).status, 404);
  assert.equal((await request(tenantUrl, endpoint, { ...body, tenantId: new mongoose.Types.ObjectId().toString() }, owner, headers)).status, 403);
  assert.equal((await request(tenantUrl, endpoint, body, undefined, headers)).status, 401);
  assert.equal((await request(tenantUrl, endpoint, body, owner, { Authorization: "Bearer " + chatKey })).status, 403);
  assert.equal((await request(tenantUrl, endpoint, body, owner, { Authorization: "Bearer invalid" })).status, 401);
  assert.equal((await request(tenantUrl, endpoint, body, owner, { ...headers, "X-CSRF-Token": "" })).status, 403);
  assert.equal((await request(tenantUrl, endpoint, body, owner, { ...headers, Origin: "https://foreign.example" })).status, 403);
  assert.equal((await request(tenantUrl, endpoint, body, owner, { ...headers, "x-actor-delegation": "ad1_" + "a".repeat(43) })).status, 403);
  const course = { _id: new mongoose.Types.ObjectId(ids.course) };
  await tenantDb.collection("courses").updateOne(course, { $set: { status: "archived" } });
  try {
    for (const role of ["owner", "admin"]) assert.equal((await request(tenantUrl, endpoint, body, sessions[role], headers)).status, 200);
    assert.equal((await request(tenantUrl, endpoint, body, sessions.lecturer, headers)).status, 404);
    assert.equal((await request(tenantUrl, endpoint, body, student, headers)).status, 404);
  } finally { await tenantDb.collection("courses").updateOne(course, { $set: { status: "active" } }); }
  const membership = { tenantId: new mongoose.Types.ObjectId(ids.tenant), userId: new mongoose.Types.ObjectId(ids.lecturer) };
  await tenantDb.collection("tenant_memberships").updateOne(membership, { $set: { status: "revoked" } });
  try { assert.equal((await request(tenantUrl, endpoint, body, sessions.lecturer, headers)).status, 403); }
  finally { await tenantDb.collection("tenant_memberships").updateOne(membership, { $set: { status: "active" } }); }
});

test("AI usage reporting scope reuses live course rights and limits quota visibility to managers", async () => {
  const endpoint = "/internal/reporting/authorize";
  const payload = { tenantId: ids.tenant, action: "usage:read" };
  const headers = { Authorization: "Bearer " + chatKey };
  const date = new Date().toISOString().slice(0, 10);
  await tenantDb.collection("daily_usage").updateOne({ tenantId: new mongoose.Types.ObjectId(ids.tenant), date }, { $set: { chatCount: 7 } }, { upsert: true });
  await tenantDb.collection("chat_quota_daily").updateOne({ tenantId: new mongoose.Types.ObjectId(ids.tenant), date: quotaDay(new Date()).date, userId: null }, { $set: { chatCount: 7 } }, { upsert: true });
  const manager = await request(tenantUrl, endpoint, payload, owner, headers);
  assert.equal(manager.status, 200);
  assert.equal(manager.body.data.quota.source, "tenant.chat_quota_daily");
  assert.equal(manager.body.data.quota.limit, 100); // same effective default as existing QuotaService
  assert.equal(manager.body.data.quota.consumed, 7);
  assert.equal(manager.body.data.quota.day, quotaDay(new Date()).date);
  assert.equal(manager.body.data.quota.timezone, "Asia/Ho_Chi_Minh");
  assert.equal(manager.body.data.quota.remaining, Math.max(0, manager.body.data.quota.limit - 7));
  await tenantDb.collection("tenants").updateOne({ _id: new mongoose.Types.ObjectId(ids.tenant) }, { $set: { "quota.maxDailyChats": 42 } });
  const changedLimit = await request(tenantUrl, endpoint, payload, owner, headers);
  assert.equal(changedLimit.body.data.quota.limit, 42);
  assert.equal(changedLimit.body.data.quota.remaining, 35);
  assert.equal((await request(tenantUrl, endpoint, payload, student, headers)).status, 403);
  assert.equal((await request(tenantUrl, endpoint, payload, owner, { Authorization: "Bearer " + docKey })).status, 403);
  assert.equal((await request(tenantUrl, endpoint, { ...payload, actorId: ids.owner }, owner, headers)).status, 400);
  const signed = await request(authUrl, "/api/v1/auth/login", { email: "lecturer@operations.example.com", password });
  const lecturer = { cookie: signed.cookie, csrfToken: signed.body.csrfToken };
  const scoped = await request(tenantUrl, endpoint, payload, lecturer, headers);
  assert.equal(scoped.status, 200); assert.equal(scoped.body.data.quota, null);
  assert.deepEqual(scoped.body.data.courses.map((item: any) => item.id), [ids.course]);
  assert.equal((await request(tenantUrl, endpoint, { ...payload, courseId: ids.hidden }, lecturer, headers)).status, 404);
  const selector = { tenantId: new mongoose.Types.ObjectId(ids.tenant), userId: new mongoose.Types.ObjectId(ids.lecturer) };
  await tenantDb.collection("tenant_memberships").updateOne(selector, { $set: { status: "revoked" } });
  try { assert.equal((await request(tenantUrl, endpoint, payload, lecturer, headers)).status, 403); }
  finally { await tenantDb.collection("tenant_memberships").updateOne(selector, { $set: { status: "active" } }); }
  const unchanged = await request(tenantUrl, endpoint, { ...payload, action: "feedback:read" }, owner, headers);
  assert.equal(unchanged.status, 200); assert.equal(Object.hasOwn(unchanged.body.data, "quota"), false);
});

test("activity API isolates tenant history, filters literal actions and exports only safe metadata", async () => {
  const path = `/api/v1/tenants/${ids.tenant}/activity`;
  const headers = { "X-Tenant-Id": ids.tenant };
  const now = new Date(Date.now() - 1000), first = new mongoose.Types.ObjectId(), second = new mongoose.Types.ObjectId();
  await tenantDb.collection("tenant_audit_logs").insertMany([
    { _id: first, tenantId: new mongoose.Types.ObjectId(ids.tenant), userId: new mongoose.Types.ObjectId(ids.owner), action: "course:update", version: 2,
      courseId: new mongoose.Types.ObjectId(ids.course), resourceType: "course", resourceId: new mongoose.Types.ObjectId(ids.course), createdAt: now,
      cookie: "tokenAdmin=never-return", email: "private@example.com", details: { password: "secret" } },
    { _id: second, tenantId: new mongoose.Types.ObjectId(ids.tenant), userId: new mongoose.Types.ObjectId(ids.owner), action: "tenant_write", createdAt: now },
    { tenantId: new mongoose.Types.ObjectId(), userId: new mongoose.Types.ObjectId(ids.owner), action: "course:update", createdAt: now }
  ]);
  const query = `?userId=${ids.owner}&pageSize=1`;
  const page = await request(tenantUrl, path + query, undefined, owner, headers);
  assert.equal(page.status, 200); assert.equal(page.body.data.total, 2);
  assert.equal(page.body.data.items[0].id, second.toString()); assert.equal(page.body.data.items[0].version, 1);
  assert.equal(page.body.data.items[0].courseId, null);
  assert.equal((await request(tenantUrl, path + query + "&page=2", undefined, owner, headers)).body.data.items[0].id, first.toString());
  const filtered = await request(tenantUrl, path + `?courseId=${ids.course}&action=course:update`, undefined, owner, headers);
  assert.equal(filtered.body.data.total, 1); assert.ok(!JSON.stringify(filtered.body).includes("never-return"));
  assert.equal((await request(tenantUrl, path + "?q=.*", undefined, owner, headers)).body.data.total, 0);
  for (const suffix of ["?page=0", "?pageSize=101", "?q=one&q=two", "?from=2026-12-01", "?userId[$ne]=x", "?actorId=spoof", "?format=csv"])
    assert.equal((await request(tenantUrl, path + suffix, undefined, owner, headers)).status, 400, suffix);
  assert.equal((await request(tenantUrl, path, undefined, student, headers)).status, 403);
  assert.equal((await request(tenantUrl, path, undefined, undefined, headers)).status, 401);
  assert.equal((await request(tenantUrl, path, undefined, owner, { "X-Tenant-Id": ids.hidden })).status, 400);
  const csv = await fetch(tenantUrl + path + `/export?courseId=${ids.course}&format=csv`, { headers: { ...headers, Cookie: owner.cookie, Origin: origin } });
  assert.equal(csv.status, 200); assert.ok(csv.headers.get("content-disposition")?.includes("attachment"));
  assert.equal(csv.headers.get("cache-control"), "no-store");
  const text = await csv.text(); assert.ok(text.includes("course:update") && !text.includes("private@example.com") && !text.includes("secret"));
  const preflight = await fetch(tenantUrl + path, { method: "OPTIONS", headers: { Origin: origin, "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "x-tenant-id" } });
  assert.equal(preflight.status, 204); assert.ok(preflight.headers.get("access-control-allow-headers")?.toLowerCase().includes("x-tenant-id"));
  const migration = await import("../scripts/activity-audit-migrate.mjs");
  assert.equal((await migration.migrateActivity(tenantDb.db!, true)).ready, true);
  assert.equal((await migration.migrateActivity(tenantDb.db!)).ready, true);
  await tenantDb.db!.command({ collMod: "tenant_audit_logs", index: { name: "activity_actor_time", hidden: true } });
  try { await assert.rejects(migration.migrateActivity(tenantDb.db!), /mismatch/); }
  finally { await tenantDb.db!.command({ collMod: "tenant_audit_logs", index: { name: "activity_actor_time", hidden: false } }); }
  await tenantDb.collection("tenant_audit_logs").dropIndex("activity_actor_time");
  await tenantDb.collection("tenant_audit_logs").createIndex({ tenantId: 1, userId: 1, createdAt: -1, _id: -1 },
    { name: "activity_actor_time", partialFilterExpression: { version: 2 } });
  try { await assert.rejects(migration.migrateActivity(tenantDb.db!), /mismatch/); }
  finally {
    await tenantDb.collection("tenant_audit_logs").dropIndex("activity_actor_time");
    await migration.migrateActivity(tenantDb.db!, true);
  }
  const collationDb = tenantDb.getClient().db("activity_collation_fixture");
  await collationDb.createCollection("tenant_audit_logs", { collation: { locale: "en", strength: 2 } });
  assert.equal((await migration.migrateActivity(collationDb, true)).ready, true);
  assert.equal((await migration.migrateActivity(collationDb)).ready, true);
});

test("activity events commit atomically with course operations and remain readable after course deletion", async () => {
  const endpoint = `/admin/tenant/${ids.tenant}/courses/create`;
  const created = await request(tenantUrl, endpoint, { code: "AUDIT", name: "Audit course" }, owner);
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const courseId = String(created.body.course._id || created.body.course.id);
  const audit = await tenantDb.collection("tenant_audit_logs").findOne({ courseId: new mongoose.Types.ObjectId(courseId), action: "course:create" });
  assert.ok(audit); assert.equal(String(audit.userId), ids.owner); assert.equal(audit.version, 2);
  const count = await tenantDb.collection("tenant_audit_logs").countDocuments({ tenantId: new mongoose.Types.ObjectId(ids.tenant) });
  assert.equal((await request(tenantUrl, endpoint, { code: "AUDIT", name: "duplicate" }, owner)).status, 409);
  assert.equal(await tenantDb.collection("tenant_audit_logs").countDocuments({ tenantId: new mongoose.Types.ObjectId(ids.tenant) }), count);
  await tenantDb.db!.command({ collMod: "tenant_audit_logs", validator: { $jsonSchema: { required: ["testRejectAudit"] } }, validationLevel: "strict" });
  try {
    assert.equal((await request(tenantUrl, endpoint, { code: "AUDITFAIL", name: "Must roll back" }, owner)).status, 500);
    assert.equal(await tenantDb.collection("courses").countDocuments({ tenantId: new mongoose.Types.ObjectId(ids.tenant), code: "AUDITFAIL" }), 0);
  } finally { await tenantDb.db!.command({ collMod: "tenant_audit_logs", validator: {} }); }
  assert.equal((await request(tenantUrl, `/admin/tenant/${ids.tenant}/courses/delete/${courseId}`, {}, owner, {}, "PATCH")).status, 200);
  const history = await request(tenantUrl, `/api/v1/tenants/${ids.tenant}/activity?courseId=${courseId}`, undefined, owner, { "X-Tenant-Id": ids.tenant });
  assert.equal(history.status, 200); assert.equal(history.body.data.total, 2);
  const detail = await request(tenantUrl, `/api/v1/tenants/${ids.tenant}/activity/${audit._id}`, undefined, owner, { "X-Tenant-Id": ids.tenant });
  assert.equal(detail.status, 200);
});

test("activity export is bounded, protects CSV formulas and denies revoked membership", async () => {
  const path = `/api/v1/tenants/${ids.tenant}/activity`;
  const headers = { "X-Tenant-Id": ids.tenant, Cookie: owner.cookie, Origin: origin };
  const legacy = { tenantId: new mongoose.Types.ObjectId(ids.tenant), userId: new mongoose.Types.ObjectId(ids.owner), createdAt: new Date(Date.now() - 1000) };
  await tenantDb.collection("tenant_audit_logs").insertOne({ ...legacy, action: "=SUM(1)" });
  const csv = await fetch(tenantUrl + path + "/export?format=csv&q=%3DSUM", { headers });
  assert.equal(csv.status, 200); assert.ok((await csv.text()).includes("\"'=SUM(1)\""));
  const bulk = Array.from({ length: 5001 }, () => ({ ...legacy, action: "tenant_write" }));
  const inserted = await tenantDb.collection("tenant_audit_logs").insertMany(bulk);
  try {
    assert.equal((await fetch(tenantUrl + path + "/export?action=tenant_write", { headers })).status, 413);
  } finally { await tenantDb.collection("tenant_audit_logs").deleteMany({ _id: { $in: Object.values(inserted.insertedIds) } }); }
  const member = await tenantDb.collection("tenant_memberships").findOne({ tenantId: new mongoose.Types.ObjectId(ids.tenant), userId: new mongoose.Types.ObjectId(ids.owner) });
  assert.ok(member);
  await tenantDb.collection("tenant_memberships").updateOne({ _id: member._id }, { $set: { status: "revoked" } });
  try { assert.equal((await fetch(tenantUrl + path + "/export", { headers })).status, 403); }
  finally { await tenantDb.collection("tenant_memberships").updateOne({ _id: member._id }, { $set: { status: member.status } }); }
});

test("native Mongo migrations, Python review privacy and Java transaction/lease tests", { timeout: 600000 }, async () => {
  const root = resolve(".");
  const python = process.env.OPERATIONS_PYTHON || "python";
  const env = { ...process.env, MONGODB_TEST_URI: mongo.getUri(), MONGODB_TEST_EXPECTED_MEMBER: new URL(mongo.getUri()).host,
    DOCUMENT_TEST_MONGODB_URI: mongo.getUri("document_sandbox") };
  const migration = await import("../scripts/operations-migrate.mjs");
  const db = await mongoose.createConnection(mongo.getUri("document_sandbox")).asPromise();
  try {
    assert.equal((await migration.migrateOperations(db.db!, "document", false)).ready, false);
    assert.equal((await migration.migrateOperations(db.db!, "document", true)).ready, true);
    assert.equal((await migration.migrateOperations(db.db!, "document", false)).missing.length, 0);
  } finally { await db.close(); }
  const run = async (command: string, args: string[], cwd: string, name: string) => {
    const child = spawn(command, args, { cwd, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout?.on("data", (data) => { output += data; }); child.stderr?.on("data", (data) => { output += data; });
    const [code] = await once(child, "exit");
    await writeFile(resolve(".test-data/operations-" + name + ".log"), output);
    assert.equal(code, 0, "Cross-language " + name + " check failed; inspect local log");
  };
  await run(python, ["-m", "pytest", "tests/unit", "tests/contract", "tests/integration", "-q"], resolve(root, "services/chat-service"), "python-native");
  await run(process.platform === "win32" ? "cmd.exe" : "mvn", process.platform === "win32"
    ? ["/d", "/s", "/c", "mvn.cmd -B -ntp -f services/document-service/pom.xml test"]
    : ["-B", "-ntp", "-f", "services/document-service/pom.xml", "test"], root, "java-native");
});

test("storage policy is Document-only and tenant usage is restricted to owners/admins", async () => {
  const body = { tenantId: ids.tenant };
  const service = { Authorization: "Bearer " + docKey };
  assert.equal((await request(tenantUrl, "/internal/storage/policy", body, owner, { Authorization: "Bearer " + chatKey })).status, 401);
  assert.equal((await request(tenantUrl, "/internal/storage/policy", { ...body, limitBytes: 1 }, undefined, service)).status, 400);
  const policy = await request(tenantUrl, "/internal/storage/policy", body, undefined, service);
  assert.equal(policy.status, 200);
  assert.ok(Number.isSafeInteger(policy.body.data.limitBytes) && policy.body.data.limitBytes > 0);
  assert.equal((await request(tenantUrl, "/internal/storage/authorize", body, undefined, service)).status, 401);
  assert.equal((await request(tenantUrl, "/internal/storage/authorize", body, student, service)).status, 403);
  assert.equal((await request(tenantUrl, "/internal/storage/authorize", body, owner, service)).body.data.actorId, ids.owner);
  const membership = await tenantDb.collection("tenant_memberships").findOne({ tenantId: new mongoose.Types.ObjectId(ids.tenant), userId: new mongoose.Types.ObjectId(ids.owner) });
  assert.ok(membership);
  await tenantDb.collection("tenant_memberships").updateOne({ _id: membership._id }, { $set: { status: "revoked" } });
  try { assert.equal((await request(tenantUrl, "/internal/storage/authorize", body, owner, service)).status, 403); }
  finally { await tenantDb.collection("tenant_memberships").updateOne({ _id: membership._id }, { $set: { status: membership.status } }); }
});
