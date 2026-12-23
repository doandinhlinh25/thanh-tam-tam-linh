/** Native Mongo + real HTTP Notification/Tenant boundary; Auth identity/SMTP are fixture boundaries. */
import { before, after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { AddressInfo } from "node:net";
import { Server } from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import express from "express";
import mongoose from "mongoose";
import nodemailer from "nodemailer";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { NotificationRepository } from "../services/notification-service/repositories/notification.repository";
import { NotificationService } from "../services/notification-service/services/notification.service";
import { notificationRouter, notificationError } from "../services/notification-service/routes/notification.route";
import { eventRequest, NotificationEvent } from "../services/notification-service/dto/request/notification.request";
import { notificationInternalRouter } from "../services/tenant-service/routes/notification.route";
import { enqueueInvitationNotification } from "../services/tenant-service/helpers/notification-outbox.helper";
import { AuthClient } from "../services/tenant-service/helpers/auth.helper";
import { hashToken } from "../services/tenant-service/helpers/token.helper";
import { errorResponse, ServiceError } from "../services/tenant-service/helpers/error.helper";
import { MembershipService } from "../services/tenant-service/services/membership.service";

const USER = "a".repeat(24), TENANT = "b".repeat(24), COURSE = "c".repeat(24), OTHER = "d".repeat(24), INVITE = "e".repeat(24);
const TOKEN = "fixture-notification-service-credential-32";
let mongo: MongoMemoryReplSet, notificationConnection: mongoose.Connection, repository: NotificationRepository, service: NotificationService;
let tenantServer: Server, inboxServer: Server, sourceServer: Server, root: string;
let active = true, actor = USER, sourceItems: NotificationEvent[] = [], ackFails = false, acknowledged: string[] = [];
const originalIdentity = AuthClient.getIdentity;
const headers = { Cookie: "tokenAdmin=fixture", Origin: "https://web.test", "X-CSRF-Token": "csrfFixture", "Content-Type": "application/json" };
function url(server: Server) { return "http://127.0.0.1:" + (server.address() as AddressInfo).port; }
async function listen(app: express.Express) { return await new Promise<Server>((resolve) => { const server = app.listen(0, "127.0.0.1", () => resolve(server)); }); }
async function close(server: Server) { await new Promise<void>((resolve) => server.close(() => resolve())); }
function event(id = "attempt-one", kind: NotificationEvent["kind"] = "document.completed"): NotificationEvent {
  return { id, kind, recipientUserId: USER, tenantId: TENANT, resourceId: "document-one", courseId: COURSE, occurredAt: new Date().toISOString() };
}
async function api(path = "", options: RequestInit = {}) { return fetch(root + "/api/v1/notifications" + path, { ...options, headers: { ...headers, ...options.headers } }); }

before(async () => {
  process.env.NOTIFICATION_EVENTS_ENABLED = "true";
  process.env.NOTIFICATION_SERVICE_TOKEN = TOKEN;
  mongo = await MongoMemoryReplSet.create({ binary: { version: "7.0.24" }, replSet: { count: 1, storageEngine: "wiredTiger" } });
  await mongoose.connect(mongo.getUri(), { dbName: "notification_tenant_test" });
  notificationConnection = await mongoose.createConnection(mongo.getUri(), { dbName: "notification_inbox_test" }).asPromise();
  repository = new NotificationRepository(notificationConnection);
  await repository.indexes();
  AuthClient.getIdentity = async (cookie) => {
    if (!active || cookie !== "tokenAdmin=fixture") throw new ServiceError("Invalid fixture session", 401, "SESSION_INVALID");
    return { id: actor, email: "fixture@example.test", fullName: "Fixture", platformRole: "user", tokenId: "x".repeat(43), csrfHash: hashToken("csrfFixture") };
  };
  const tenant = express();
  tenant.use(express.json());
  tenant.use("/internal", notificationInternalRouter);
  tenant.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => errorResponse(res, error));
  tenantServer = await listen(tenant);
  const source = express();
  source.use(express.json());
  source.use((req, res, next) => { if (req.get("authorization") !== "Bearer " + TOKEN) { res.status(401).json({ code: "error", reasonCode: "SERVICE_CREDENTIAL_INVALID" }); return; } next(); });
  source.post("/internal/notifications/pending", (_req, res) => res.json({ code: "success", data: { items: sourceItems } }));
  source.post("/internal/notifications/ack", (req, res) => { if (ackFails) { res.status(503).json({ code: "error" }); return; } acknowledged.push(req.body.id); res.json({ code: "success", data: { accepted: true } }); });
  sourceServer = await listen(source);
  service = new NotificationService(repository, { tenantUrl: url(tenantServer), tenantToken: TOKEN, documentUrl: url(sourceServer), documentToken: TOKEN, enabled: true, workerEnabled: true, documentDeletedEnabled: false, allowedOrigins: ["https://web.test"] });
  const inbox = express();
  inbox.use(express.json({ limit: "8kb" }));
  inbox.use(notificationRouter(service));
  inbox.use(notificationError);
  inboxServer = await listen(inbox);
  root = url(inboxServer);
});

beforeEach(async () => {
  active = true; actor = USER; sourceItems = []; ackFails = false; acknowledged = [];
  service.config.documentDeletedEnabled = false;
  for (const name of ["tenants", "tenant_memberships", "courses", "course_enrollments", "tenant_invitations", "notification_outbox", "tenant_audit_logs"]) await mongoose.connection.collection(name).deleteMany({});
  await notificationConnection.collection("notifications").deleteMany({});
  await mongoose.connection.collection("tenants").insertOne({ _id: new mongoose.Types.ObjectId(TENANT), status: "active", deleted: false, revision: 0, quota: { maxUsers: 100 } });
  await mongoose.connection.collection("tenant_memberships").insertOne({ tenantId: new mongoose.Types.ObjectId(TENANT), userId: new mongoose.Types.ObjectId(USER), role: "student", status: "active", deleted: false });
  await mongoose.connection.collection("courses").insertOne({ _id: new mongoose.Types.ObjectId(COURSE), tenantId: new mongoose.Types.ObjectId(TENANT), status: "active", deleted: false });
  await mongoose.connection.collection("course_enrollments").insertOne({ tenantId: new mongoose.Types.ObjectId(TENANT), courseId: new mongoose.Types.ObjectId(COURSE), userId: new mongoose.Types.ObjectId(USER), status: "active" });
});

after(async () => {
  AuthClient.getIdentity = originalIdentity;
  await Promise.all([close(inboxServer), close(tenantServer), close(sourceServer)]);
  await notificationConnection.close(); await mongoose.disconnect(); await mongo.stop();
});

test("document deletion is course-scoped, idempotent and visible only while authorized", async () => {
  service.config.documentDeletedEnabled = true;
  const deletion = event("document:del-fixture", "document.deleted");
  assert.throws(() => eventRequest(deletion, "tenant"));
  assert.throws(() => eventRequest({ ...deletion, courseId: null }, "document"));
  sourceItems = [deletion];
  await service.drain("document");
  await service.drain("document");
  const result = await api();
  assert.equal(result.status, 200);
  const items = (await result.json()).data.items;
  assert.equal(items.length, 1);
  assert.equal(items[0].type, deletion.kind);
  assert.equal(items[0].message, "Tài liệu đã được xóa");
  actor = OTHER;
  assert.deepEqual((await (await api()).json()).data.items, []);
  actor = USER;
  await mongoose.connection.collection("course_enrollments").updateOne(
    { userId: new mongoose.Types.ObjectId(USER) }, { $set: { status: "removed" } }
  );
  assert.deepEqual((await (await api()).json()).data.items, []);
});

test("outbox replay after ack failure creates one durable alert and preserves read state", async () => {
  sourceItems = [event()]; ackFails = true;
  await assert.rejects(() => service.drain("document"));
  assert.equal(await notificationConnection.collection("notifications").countDocuments(), 1);
  const id = await repository.insert("document", sourceItems[0]);
  const first = await api("/" + id, { method: "PATCH", body: JSON.stringify({ read: true }) });
  assert.equal(first.status, 200, await first.clone().text());
  const at = (await first.json()).data.readAt;
  ackFails = false;
  await Promise.all([service.drain("document"), service.drain("document")]);
  assert.equal(await notificationConnection.collection("notifications").countDocuments(), 1);
  assert.equal((await (await api("/" + id)).json()).data.readAt, at);
  assert.ok(acknowledged.length > 0);
});

test("owner isolation, unread toggle, query validation and stable cursor", async () => {
  const own = await repository.insert("document", event("own"));
  await repository.insert("document", { ...event("other"), recipientUserId: OTHER });
  await repository.insert("document", event("own-two", "document.failed"));
  const page = (await (await api("?limit=1")).json()).data;
  assert.equal(page.items.length, 1); assert.ok(page.nextCursor);
  const next = (await (await api("?limit=1&cursor=" + page.nextCursor)).json()).data;
  assert.equal(next.items.length, 1); assert.notEqual(page.items[0].id, next.items[0].id);
  assert.equal((await api("?unreadOnly=true&cursor=" + page.nextCursor)).status, 400);
  const malformed = JSON.parse(Buffer.from(page.nextCursor, "base64url").toString("utf8"));
  malformed[3] = [malformed[3]];
  assert.equal((await api("?cursor=" + Buffer.from(JSON.stringify(malformed)).toString("base64url"))).status, 400);
  assert.equal((await api("?limit=100")).status, 400);
  assert.equal((await api("?actorId=spoof")).status, 400);
  assert.equal((await api("/" + own, { method: "PATCH", body: JSON.stringify({ read: true, recipientUserId: OTHER }) })).status, 400);
  await api("/" + own, { method: "PATCH", body: JSON.stringify({ read: true }) });
  assert.equal((await (await api("?unreadOnly=true")).json()).data.items.length, 1);
  await api("/" + own, { method: "PATCH", body: JSON.stringify({ read: false }) });
  assert.equal((await (await api("?unreadOnly=true")).json()).data.items.length, 2);
  actor = OTHER;
  assert.equal((await api("/" + own)).status, 404);
});

test("Origin, CSRF, current session/course/membership revocation are enforced", async () => {
  const id = await repository.insert("document", event());
  assert.equal((await api("/" + id, { method: "PATCH", headers: { Origin: "https://evil.test" }, body: '{"read":true}' })).status, 403);
  assert.equal((await api("/" + id, { method: "PATCH", headers: { "X-CSRF-Token": "wrong" }, body: '{"read":true}' })).status, 403);
  await mongoose.connection.collection("course_enrollments").updateMany({}, { $set: { status: "dropped" } });
  assert.deepEqual((await (await api()).json()).data.items, []);
  assert.equal((await api("/" + id)).status, 404);
  active = false;
  assert.equal((await api()).status, 401);
});

test("invitation is durable, owner-bound and readable before membership; revoked/expired hidden", async () => {
  await mongoose.connection.collection("tenant_memberships").deleteMany({});
  await mongoose.connection.collection("tenant_invitations").insertOne({ _id: new mongoose.Types.ObjectId(INVITE), tenantId: new mongoose.Types.ObjectId(TENANT), recipientUserId: new mongoose.Types.ObjectId(USER), status: "pending", expiresAt: new Date(Date.now() + 60000) });
  await mongoose.connection.transaction(async (session) => { await enqueueInvitationNotification({ id: INVITE, tenantId: TENANT }, USER, session); });
  await service.drain("tenant");
  const data = (await (await api()).json()).data;
  assert.equal(data.items.length, 1); assert.equal(data.items[0].type, "tenant.invitation");
  assert.equal(JSON.stringify(data).includes("tokenHash"), false);
  assert.equal((await mongoose.connection.collection("notification_outbox").findOne({}))?.sent, true);
  await mongoose.connection.collection("tenant_invitations").updateMany({}, { $set: { status: "revoked" } });
  assert.deepEqual((await (await api()).json()).data.items, []);
});

test("producer transaction rollback leaves no deliverable invitation; wrong credential rejected", async () => {
  await assert.rejects(() => mongoose.connection.transaction(async (session) => { await enqueueInvitationNotification({ id: INVITE, tenantId: TENANT }, USER, session); throw new Error("fixture rollback"); }));
  assert.equal(await mongoose.connection.collection("notification_outbox").countDocuments(), 0);
  const bad = await fetch(url(tenantServer) + "/internal/notifications/pending", { method: "POST", headers: { Authorization: "Bearer wrong", "Content-Type": "application/json" }, body: "{}" });
  assert.equal(bad.status, 401);
});

test("late revocation blocks output and source validation rejects identity/content fields", async () => {
  await repository.insert("document", event());
  const original = repository.list.bind(repository);
  repository.list = async (...args) => { const result = await original(...args); active = false; return result; };
  try { assert.equal((await api()).status, 401); } finally { repository.list = original; }
  assert.throws(() => eventRequest({ ...event(), token: "SECRET" }, "document"));
  assert.throws(() => eventRequest(event(), "tenant"));
  assert.throws(() => eventRequest({ ...event(), recipientUserId: [USER] }, "document"));
  assert.throws(() => eventRequest({ ...event(), occurredAt: "2026-02-30T00:00:00Z" }, "document"));
  service.config.enabled = false;
  assert.equal((await api()).status, 403);
  service.config.enabled = true;
});

test("missing browser proof and wrong service credential retain distinct semantics", async () => {
  assert.equal((await fetch(root + "/api/v1/notifications")).status, 401);
  const id = await repository.insert("document", event());
  assert.equal((await fetch(root + "/api/v1/notifications/" + id, { method: "PATCH", headers: { Cookie: headers.Cookie, "Content-Type": "application/json" }, body: '{"read":true}' })).status, 403);
  const token = service.config.tenantToken;
  service.config.tenantToken = "wrong-but-long-enough-credential-32-characters";
  try {
    const response = await api();
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.errorCode, "DEPENDENCY_UNAVAILABLE");
  } finally { service.config.tenantToken = token; }
});

test("deleted events drain and acknowledge while hidden from the legacy inbox", async () => {
  const deleted = event("document:delete-attempt", "document.deleted");
  const completed = event("document:later-completion");
  sourceItems = [deleted, completed];
  await service.drain("document");
  assert.deepEqual(acknowledged, [deleted.id, completed.id]);
  assert.equal(await notificationConnection.collection("notifications").countDocuments(), 2);
  const page = (await (await api()).json()).data;
  assert.deepEqual(page.items.map((item: any) => item.type), ["document.completed"]);
  const id = await repository.insert("document", deleted);
  assert.equal((await api("/" + id)).status, 404);
  assert.equal((await api("/" + id, { method: "PATCH", body: '{"read":true}' })).status, 404);
  assert.equal((await repository.get(id, USER)).readAt, null);
  assert.equal((await api("?includeDeleted=true")).status, 400);
});

test("enabled deletion alerts display canonical message and preserve read state on replay", async () => {
  service.config.documentDeletedEnabled = true;
  sourceItems = [event("document:delete-replayed", "document.deleted")];
  ackFails = true;
  await assert.rejects(() => service.drain("document"));
  const id = await repository.insert("document", sourceItems[0]);
  const detail = await api("/" + id);
  assert.equal(detail.status, 200, await detail.clone().text());
  const item = (await detail.json()).data;
  assert.equal(item.type, "document.deleted");
  assert.equal(item.message, "Tài liệu đã được xóa");
  assert.equal(item.resourceId, sourceItems[0].resourceId);
  assert.equal(Object.hasOwn(item, "recipientUserId"), false);
  const marked = await api("/" + id, { method: "PATCH", body: '{"read":true}' });
  assert.equal(marked.status, 200);
  const readAt = (await marked.json()).data.readAt;
  ackFails = false;
  await Promise.all([service.drain("document"), service.drain("document")]);
  assert.equal(await notificationConnection.collection("notifications").countDocuments(), 1);
  assert.equal((await (await api("/" + id)).json()).data.readAt, readAt);
  assert.equal((await (await api("?unreadOnly=true")).json()).data.items.length, 0);
  const unread = await api("/" + id, { method: "PATCH", body: '{"read":false}' });
  assert.equal(unread.status, 200);
  assert.equal((await (await api("?unreadOnly=true")).json()).data.items.length, 1);
  service.config.documentDeletedEnabled = false;
  assert.deepEqual((await (await api()).json()).data.items, []);
  assert.equal((await api("/" + id)).status, 404);
});

test("deletion alerts reuse live course and tenant rights even though document no longer exists", async () => {
  service.config.documentDeletedEnabled = true;
  const courseId = await repository.insert("document", event("course-deletion", "document.deleted"));
  const privateId = await repository.insert("document", { ...event("private-deletion", "document.deleted"), courseId: null });
  const foreignId = await repository.insert("document", { ...event("foreign-deletion", "document.deleted"), tenantId: OTHER });
  const otherOwnerId = await repository.insert("document", { ...event("other-owner-deletion", "document.deleted"), recipientUserId: OTHER });
  assert.equal((await api("/" + courseId)).status, 200);
  assert.equal((await api("/" + privateId)).status, 404);
  assert.equal((await api("/" + foreignId)).status, 404);
  assert.equal((await api("/" + otherOwnerId)).status, 404);
  await mongoose.connection.collection("course_enrollments").updateMany({}, { $set: { status: "dropped" } });
  assert.equal((await api("/" + courseId)).status, 404);
  assert.equal((await api("/" + courseId, { method: "PATCH", body: '{"read":true}' })).status, 404);
  assert.equal((await api("/" + privateId)).status, 404);
  await mongoose.connection.collection("tenant_memberships").updateMany({}, { $set: { status: "revoked" } });
  assert.equal((await api("/" + privateId)).status, 404);
  assert.deepEqual((await (await api()).json()).data.items, []);
  active = false;
  assert.equal((await api("/" + privateId)).status, 401);
});

test("deletion alerts disappear with inactive course or tenant and retain CSRF checks", async () => {
  service.config.documentDeletedEnabled = true;
  const id = await repository.insert("document", event("delete-scope-change", "document.deleted"));
  assert.equal((await api("/" + id, { method: "PATCH", headers: { "X-CSRF-Token": "wrong" }, body: '{"read":true}' })).status, 403);
  assert.equal((await api("/" + id, { method: "PATCH", headers: { Origin: "https://evil.test" }, body: '{"read":true}' })).status, 403);
  await mongoose.connection.collection("courses").updateMany({}, { $set: { status: "archived" } });
  assert.equal((await api("/" + id)).status, 404);
  await mongoose.connection.collection("courses").updateMany({}, { $set: { status: "active" } });
  await mongoose.connection.collection("tenants").updateMany({}, { $set: { status: "suspended" } });
  assert.equal((await api("/" + id)).status, 404);
});

test("notification cursor binds deletion visibility and accepts legacy cursors only while disabled", async () => {
  await repository.insert("document", event("page-completed"));
  await repository.insert("document", event("page-failed", "document.failed"));
  await repository.insert("document", event("page-deleted", "document.deleted"));
  const page = (await (await api("?limit=1")).json()).data;
  assert.ok(page.nextCursor);
  const legacy = Buffer.from(JSON.stringify(JSON.parse(Buffer.from(page.nextCursor, "base64url").toString()).slice(0, 4))).toString("base64url");
  assert.equal((await api("?limit=1&cursor=" + legacy)).status, 200);
  service.config.documentDeletedEnabled = true;
  assert.equal((await api("?limit=1&cursor=" + legacy)).status, 400);
  assert.equal((await api("?limit=1&cursor=" + page.nextCursor)).status, 400);
  const enabled = (await (await api("?limit=1")).json()).data;
  assert.ok(enabled.nextCursor);
  assert.equal((await api("?limit=1&cursor=" + enabled.nextCursor)).status, 200);
  service.config.documentDeletedEnabled = false;
  assert.equal((await api("?limit=1&cursor=" + enabled.nextCursor)).status, 400);
});

test("deleted event remains Document-only with strict identity/content validation", () => {
  const deleted = event("document:delete-validator", "document.deleted");
  assert.equal(eventRequest(deleted, "document").kind, "document.deleted");
  assert.throws(() => eventRequest(deleted, "tenant"));
  assert.throws(() => eventRequest({ ...deleted, kind: "document.removed" }, "document"));
  assert.throws(() => eventRequest({ ...deleted, body: "private content" }, "document"));
  assert.throws(() => eventRequest({ ...deleted, recipientUserId: [USER] }, "document"));
  assert.throws(() => eventRequest({ ...deleted, occurredAt: "2026-02-30T00:00:00Z" }, "document"));
});

test("additive migration checks real index options and rejects partial readiness", async () => {
  const { ensureNotificationIndex, notificationIndexes } = await import("../scripts/notification-migrate.mjs");
  const db = mongoose.connection.db!;
  assert.equal(await ensureNotificationIndex(db, notificationIndexes.outbox), false);
  assert.equal(await ensureNotificationIndex(db, notificationIndexes.outbox, true), true);
  assert.equal(await ensureNotificationIndex(db, notificationIndexes.outbox), true);
  await db.collection("notification_outbox").dropIndex(notificationIndexes.outbox.name);
  await db.collection("notification_outbox").createIndex(notificationIndexes.outbox.key, { name: notificationIndexes.outbox.name, partialFilterExpression: { sent: false } });
  await assert.rejects(() => ensureNotificationIndex(db, notificationIndexes.outbox));
});

test("actual create/resend invitation preserves activity audit, Auth recipient and token-free notification", async () => {
  const provision = AuthClient.provisionAccount, transport = nodemailer.createTransport;
  process.env.SMTP_URL = "smtp://fixture.invalid"; process.env.MAIL_FROM = "fixture@example.test"; process.env.APP_URL = "https://web.test";
  AuthClient.provisionAccount = async () => ({ id: OTHER, email: "invitee@example.test" } as any);
  nodemailer.createTransport = (() => ({ sendMail: async () => ({ messageId: "fixture-message" }) })) as any;
  await mongoose.connection.collection("tenant_memberships").updateOne({}, { $set: { role: "tenant_owner" } });
  try {
    const first = await MembershipService.createInvitation({ tenantId: TENANT, invitedBy: USER, email: "invitee@example.test", role: "student" });
    const bound = await mongoose.connection.collection("tenant_invitations").findOne({ _id: new mongoose.Types.ObjectId(first.id) });
    assert.equal(String(bound?.recipientUserId), OTHER);
    const audit = mongoose.connection.collection("tenant_audit_logs");
    const firstAudit = await audit.findOne({ action: "invitation:create", resourceId: new mongoose.Types.ObjectId(first.id) });
    assert.ok(firstAudit, "Creating an invitation must retain main's structured activity event");
    assert.equal(String(firstAudit.tenantId), TENANT); assert.equal(String(firstAudit.userId), USER);
    assert.equal(firstAudit.version, 2); assert.equal(firstAudit.resourceType, "invitation");
    await service.drain("tenant");
    actor = OTHER;
    const firstInbox = (await (await api()).json()).data.items;
    assert.equal(firstInbox.length, 1);
    assert.equal(JSON.stringify(firstInbox).includes("token"), false);
    const second = await MembershipService.resendInvitation(TENANT, String(first.id), USER);
    assert.notEqual(String(second.id), String(first.id));
    assert.equal(await audit.countDocuments({ action: "invitation:create" }), 2);
    assert.equal(await audit.countDocuments({ action: "invitation:resend:requested", resourceId: new mongoose.Types.ObjectId(first.id) }), 1);
    assert.ok(await audit.findOne({ action: "invitation:create", resourceId: new mongoose.Types.ObjectId(second.id) }));
    await service.drain("tenant");
    const current = (await (await api()).json()).data.items;
    assert.equal(current.length, 1); assert.equal(current[0].resourceId, String(second.id));
  } finally { AuthClient.provisionAccount = provision; nodemailer.createTransport = transport; }
});

test("SMTP failure revokes invitation and does not create a notification event", async () => {
  const provision = AuthClient.provisionAccount, transport = nodemailer.createTransport;
  process.env.SMTP_URL = "smtp://fixture.invalid"; process.env.MAIL_FROM = "fixture@example.test";
  AuthClient.provisionAccount = async () => ({ id: OTHER, email: "invitee@example.test" } as any);
  nodemailer.createTransport = (() => ({ sendMail: async () => { throw new Error("fixture SMTP unavailable"); } })) as any;
  await mongoose.connection.collection("tenant_memberships").updateOne({}, { $set: { role: "tenant_owner" } });
  try {
    await assert.rejects(() => MembershipService.createInvitation({ tenantId: TENANT, invitedBy: USER, email: "invitee@example.test", role: "student" }));
    assert.equal(await mongoose.connection.collection("notification_outbox").countDocuments(), 0);
    assert.equal((await mongoose.connection.collection("tenant_invitations").findOne({}))?.status, "revoked");
  } finally { AuthClient.provisionAccount = provision; nodemailer.createTransport = transport; }
});

async function migrationCli(uris: Record<string, string>, apply = false) {
  const child = spawn(process.execPath, ["scripts/notification-migrate.mjs", ...(apply ? ["--apply"] : [])], {
    env: { ...process.env, ...uris }, windowsHide: true, stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  child.stdout.on("data", (part) => { output += part.toString(); });
  child.stderr.on("data", (part) => { output += part.toString(); });
  const [code] = await once(child, "exit");
  return { code, output };
}

test("migration CLI requires an explicit database for every URI before any write", async () => {
  const names = { NOTIFICATION_MONGODB_URI: mongo.getUri("notification_explicit_check"), TENANT_MONGODB_URI: mongo.getUri("tenant_explicit_check"), DOCUMENT_MONGODB_URI: mongo.getUri("document_explicit_check") };
  const result = await migrationCli({ ...names, DOCUMENT_MONGODB_URI: mongo.getUri("remove_database").replace("/remove_database", "/") }, true);
  assert.notEqual(result.code, 0, "An origin-only URI must not be accepted as a database target");
  const client = notificationConnection.getClient();
  assert.equal((await client.db("notification_explicit_check").listCollections().toArray()).length, 0, "Validate all target URIs before creating any index");
  assert.equal((await client.db("test").listCollections().toArray()).some((row) => row.name === "notification_outbox"), false);
});

test("migration CLI exits nonzero when dry-run requires indexes and zero only when ready", async () => {
  const names = { NOTIFICATION_MONGODB_URI: mongo.getUri("notification_cli_ready"), TENANT_MONGODB_URI: mongo.getUri("tenant_cli_ready"), DOCUMENT_MONGODB_URI: mongo.getUri("document_cli_ready") };
  const missing = await migrationCli(names);
  assert.notEqual(missing.code, 0, "Missing required indexes cannot be a successful readiness gate");
  assert.match(missing.output, /migration-required/);
  assert.equal((await migrationCli(names, true)).code, 0);
  assert.equal((await migrationCli(names)).code, 0);
});
