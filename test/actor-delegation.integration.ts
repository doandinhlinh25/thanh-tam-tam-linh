import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { once } from "node:events";
import { createServer } from "node:net";
import { createServer as createHttpServer } from "node:http";
import { spawn, ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve, join, sep } from "node:path";
import { createRequire } from "node:module";
import { createHash, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import argon2 from "argon2";
import { MongoMemoryReplSet } from "mongodb-memory-server";

const jwt = createRequire(resolve("services/auth-service/package.json"))("jsonwebtoken");
const origin = "http://localhost:3000";
const password = "Actor-test-password-2026!";
const jwtSecret = "actor-test-jwt-secret-at-least-32-characters";
const mfaEncryptionKey = randomBytes(32).toString("base64");
const credentials = {
  authTenant: "actor-test-auth-tenant-secret-at-least-32-characters",
  chat: "actor-test-chat-secret-at-least-32-characters",
  retrieval: "actor-test-retrieval-secret-at-least-32-characters",
  document: "actor-test-document-secret-at-least-32-characters"
};
const scope = {
  tenantId: new mongoose.Types.ObjectId().toString(),
  courseId: new mongoose.Types.ObjectId().toString(),
  action: "chat:ask"
};
const otherScope = {
  tenantId: new mongoose.Types.ObjectId().toString(),
  courseId: new mongoose.Types.ObjectId().toString(),
  action: "chat:ask"
};
const users: Record<string, any> = {};
const sessions: Record<string, any> = {};
const processes: ChildProcess[] = [];
const output: string[] = [];
const dataRoot = resolve(".test-data");
let dataPath: string;
let mongo: MongoMemoryReplSet;
let authDb: mongoose.Connection;
let tenantDb: mongoose.Connection;
let authUrl: string;
let tenantUrl: string;
let disabledAuth: string;
let faultTenant: string;
let upstreamStatus = 401;
let upstreamPayload: unknown = {};
let upstreamBodyDelayMs = 0;
let forwardedCookie: string | undefined;
let forwardedCredential: string | undefined;
let forwardedAudience: string | undefined;
const upstream = createHttpServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json");
  if (req.url === "/health/ready") {
    res.end("{}");
    return;
  }
  forwardedCookie = req.headers.cookie;
  forwardedCredential = req.headers.authorization;
  let body = "";
  for await (const part of req) body += part;
  forwardedAudience = JSON.parse(body || "{}").audience;
  res.statusCode = upstreamStatus;
  const payload =
    typeof upstreamPayload === "string" ? upstreamPayload : JSON.stringify(upstreamPayload);
  if (upstreamBodyDelayMs) {
    res.flushHeaders();
    await new Promise((done) => setTimeout(done, upstreamBodyDelayMs));
  }
  if (!res.destroyed) res.end(payload);
});

async function freePort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = (server.address() as { port: number }).port;
  await new Promise<void>((done) => server.close(() => done()));
  return port;
}

async function startService(service: string, overrides: Record<string, string> = {}) {
  const port = await freePort();
  const url = "http://127.0.0.1:" + port;
  const child = spawn(process.execPath, ["--import", "tsx", "index.ts"], {
    cwd: resolve("services", service),
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: String(port),
      MONGODB_URI: mongo.getUri(
        service === "auth-service" ? "actor_auth_test" : "actor_tenant_test"
      ),
      JWT_SECRET: jwtSecret,
      ALLOWED_ORIGINS: origin,
      APP_URL: origin,
      AUTH_SERVICE_URL: authUrl,
      AUTH_TENANT_TOKEN: credentials.authTenant,
      CHAT_SERVICE_TOKEN: credentials.chat,
      DOCUMENT_SERVICE_TOKEN: credentials.document,
      RETRIEVAL_SERVICE_TOKEN: credentials.retrieval,
      ACTOR_DELEGATION_ENABLED: "true",
      AUTH_MFA_ENCRYPTION_KEY: mfaEncryptionKey,
      AUTH_MFA_KEY_ID: "actor-integration-test-key",
      AUTH_MFA_ISSUER: "Actor Session Integration Test",
      SUPER_ADMIN_ID: "aaaaaaaaaaaaaaaaaaaaaaaa",
      SUPER_ADMIN_EMAIL: "super-admin@example.com",
      SUPER_ADMIN_PASSWORD: "Actor-super-test-password-2026!",
      ...overrides
    }
  });
  processes.push(child);
  child.stdout?.on("data", (data) => output.push(String(data)));
  child.stderr?.on("data", (data) => output.push(String(data)));
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(service + " exited: " + output.join("\n"));
    try {
      if ((await fetch(url + "/health/ready", { signal: AbortSignal.timeout(1000) })).ok)
        return url;
    } catch {}
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error("Actor fixture service not ready: " + output.join("\n"));
}

async function request(
  base: string,
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
  method = "POST"
) {
  const response = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000)
  });
  return {
    status: response.status,
    body: (await response.json()) as any,
    cookie: response.headers.get("set-cookie")?.split(";")[0],
    cache: response.headers.get("cache-control")
  };
}

async function issue(
  name: string,
  selected = scope,
  extra: Record<string, string> = {},
  base = authUrl
) {
  return request(base, "/internal/actor-delegations", selected, {
    Authorization: "Bearer " + credentials.chat,
    Cookie: sessions[name].cookie,
    "X-CSRF-Token": sessions[name].csrfToken,
    ...extra
  });
}

async function check(
  reference: string,
  consumer: "retrieval" | "document" = "retrieval",
  selected = scope,
  extra: Record<string, string> = {},
  base = tenantUrl
) {
  return request(base, "/internal/authorization/actor-delegation", selected, {
    Authorization: "Bearer " + credentials[consumer],
    "X-Actor-Delegation": reference,
    ...extra
  });
}

before(
  async () => {
    await mkdir(dataRoot, { recursive: true });
    dataPath = await mkdtemp(join(dataRoot, "actor-delegation-"));
    mongo = await MongoMemoryReplSet.create({
      binary: { version: "7.0.24" },
      instanceOpts: [{ dbPath: dataPath, args: ["--wiredTigerCacheSizeGB", "0.25"] }],
      replSet: { count: 1, storageEngine: "wiredTiger" }
    });
    authDb = await mongoose.createConnection(mongo.getUri("actor_auth_test")).asPromise();
    tenantDb = await mongoose.createConnection(mongo.getUri("actor_tenant_test")).asPromise();
    const hash = await argon2.hash(password);
    for (const name of ["owner", "manager", "lecturer", "student", "outsider", "platform"]) {
      users[name] = {
        _id: new mongoose.Types.ObjectId(),
        fullName: name,
        email: name + "@example.com",
        password: hash,
        platformRole: name === "platform" ? "platform_admin" : "user",
        status: "active",
        deleted: false,
        authVersion: 0
      };
    }
    await authDb.collection("accounts-admin").insertMany(Object.values(users));
    authUrl = await startService("auth-service");
    tenantUrl = await startService("tenant-service");
    disabledAuth = await startService("auth-service", { ACTOR_DELEGATION_ENABLED: "false" });
    upstream.listen(0, "127.0.0.1");
    await once(upstream, "listening");
    faultTenant = await startService("tenant-service", {
      AUTH_SERVICE_URL: "http://127.0.0.1:" + (upstream.address() as { port: number }).port
    });
    for (const name of Object.keys(users)) {
      const result = await request(
        authUrl,
        "/api/v1/auth/login",
        { email: users[name].email, password },
        { Origin: origin }
      );
      assert.equal(result.status, 200);
      sessions[name] = { cookie: result.cookie!, csrfToken: result.body.csrfToken };
    }
    const superLogin = await request(
      authUrl,
      "/api/v1/auth/login",
      { email: "super-admin@example.com", password: "Actor-super-test-password-2026!" },
      { Origin: origin }
    );
    sessions.super = { cookie: superLogin.cookie!, csrfToken: superLogin.body.csrfToken };
    for (const [index, selected] of [scope, otherScope].entries()) {
      await tenantDb.collection("tenants").insertOne({
        _id: new mongoose.Types.ObjectId(selected.tenantId),
        name: "Actor tenant" + index,
        code: "actor-tenant-" + index,
        status: "active",
        deleted: false,
        revision: 0,
        quota: { maxCourses: 50, maxUsers: 50, maxDailyChats: 100, maxStorageMB: 500 }
      });
      await tenantDb.collection("courses").insertOne({
        _id: new mongoose.Types.ObjectId(selected.courseId),
        tenantId: new mongoose.Types.ObjectId(selected.tenantId),
        name: "Actor course",
        code: "ACTOR",
        status: "active",
        deleted: false
      });
    }
    await tenantDb.collection("tenant_memberships").insertMany(
      ["owner", "manager", "lecturer", "student"].map((name) => ({
        tenantId: new mongoose.Types.ObjectId(scope.tenantId),
        userId: users[name]._id,
        role: name === "owner" ? "tenant_owner" : name === "manager" ? "tenant_admin" : name,
        status: "active",
        deleted: false
      }))
    );
    await tenantDb.collection("lecturer_assignments").insertOne({
      tenantId: new mongoose.Types.ObjectId(scope.tenantId),
      courseId: new mongoose.Types.ObjectId(scope.courseId),
      userId: users.lecturer._id
    });
    await tenantDb.collection("course_enrollments").insertOne({
      tenantId: new mongoose.Types.ObjectId(scope.tenantId),
      courseId: new mongoose.Types.ObjectId(scope.courseId),
      userId: users.student._id,
      status: "active"
    });
  },
  { timeout: 90000 }
);

after(async () => {
  await Promise.all(
    processes.map(async (child) => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const exited = once(child, "exit");
      child.kill();
      await exited;
    })
  );
  if (upstream.listening) await new Promise<void>((done) => upstream.close(() => done()));
  await authDb?.close();
  await tenantDb?.close();
  await mongo?.stop();
  if (dataPath) {
    assert.ok(resolve(dataPath).startsWith(dataRoot + sep));
    await rm(dataPath, { recursive: true, force: true });
  }
});

test("Auth issues hashed short-lived scope-bound reference, not a permission or browser session", async () => {
  const result = await issue("student");
  assert.equal(result.status, 201);
  assert.equal(result.cookie, undefined);
  assert.equal(result.cache, "no-store");
  const grant = result.body.data;
  assert.match(grant.actorDelegation, /^ad1_[A-Za-z0-9_-]{43}$/);
  assert.equal(grant.actorId, String(users.student._id));
  assert.equal(grant.action, "chat:ask");
  assert.equal(grant.allowed, undefined);
  assert.ok(Date.parse(grant.expiresAt) <= Date.now() + 60000);
  const row = await authDb
    .collection("actor_delegations")
    .findOne({ referenceHash: createHash("sha256").update(grant.actorDelegation).digest("hex") });
  assert.ok(row);
  assert.equal(row.actorDelegation, undefined);
  assert.ok(!JSON.stringify(row).includes(sessions.student.cookie));
  for (const consumer of ["retrieval", "document"] as const) {
    const allowed = await check(grant.actorDelegation, consumer);
    assert.equal(allowed.status, 200);
    assert.deepEqual(
      { ...allowed.body.data, expiresAt: undefined, checkedAt: undefined },
      {
        allowed: true,
        actorId: String(users.student._id),
        ...scope,
        audience: consumer,
        expiresAt: undefined,
        checkedAt: undefined
      }
    );
    assert.equal(allowed.body.data.csrfHash, undefined);
    assert.equal(allowed.body.data.tokenId, undefined);
  }
});

test("service boundaries separate issuer, Auth introspection and Retrieval/Document; no cookie fallback", async () => {
  const ref = (await issue("owner")).body.data.actorDelegation;
  for (const credential of [
    credentials.authTenant,
    credentials.document,
    credentials.retrieval,
    "wrong"
  ]) {
    assert.equal(
      (await issue("owner", scope, { Authorization: "Bearer " + credential })).status,
      401
    );
  }
  for (const credential of [credentials.chat, credentials.authTenant, "wrong"]) {
    const result = await check(ref, "retrieval", scope, {
      Authorization: "Bearer " + credential,
      Cookie: sessions.owner.cookie
    });
    assert.equal(result.status, 401);
    assert.equal(result.body.error.errorCode, "SERVICE_CREDENTIAL_INVALID");
  }
  assert.equal(
    (await issue("owner", scope, { Cookie: "" })).body.error.errorCode,
    "SESSION_INVALID"
  );
  assert.equal(
    (await issue("owner", scope, { "X-CSRF-Token": sessions.student.csrfToken })).body.error
      .errorCode,
    "CSRF_INVALID"
  );
  const unknown = await check("ad1_" + "X".repeat(43), "document", scope, {
    Cookie: sessions.owner.cookie
  });
  assert.equal(unknown.status, 403);
  assert.equal(unknown.body.error.errorCode, "ACTOR_DELEGATION_INVALID");
  const direct = await request(
    authUrl,
    "/internal/actor-delegations/introspect",
    { ...scope, audience: "document" },
    {
      Authorization: "Bearer " + credentials.document,
      "X-Actor-Delegation": ref
    }
  );
  assert.equal(direct.status, 401);
  assert.equal((await issue("owner", scope, {}, disabledAuth)).status, 503);
});

test("strict selectors, audience/action/actor spoofing and cross-tenant references fail closed", async () => {
  const ref = (await issue("student")).body.data.actorDelegation;
  for (const body of [
    { ...scope, actorId: String(users.owner._id) },
    { ...scope, userId: String(users.owner._id) },
    { ...scope, audience: "document" },
    { ...scope, action: "document:upload" },
    { tenantId: scope.tenantId },
    {}
  ]) {
    assert.equal(
      (
        await request(tenantUrl, "/internal/authorization/actor-delegation", body, {
          Authorization: "Bearer " + credentials.retrieval,
          "X-Actor-Delegation": ref
        })
      ).status,
      400
    );
  }
  assert.equal(
    (await check(ref, "document", otherScope)).body.error.errorCode,
    "ACTOR_DELEGATION_SCOPE_MISMATCH"
  );
  const forged = await check(ref, "retrieval", scope, {
    "X-User-Id": String(users.owner._id),
    "X-Tenant-Id": otherScope.tenantId
  });
  assert.equal(forged.body.data.actorId, String(users.student._id));
  for (const addition of [
    { actorId: String(users.owner._id) },
    { ttlSeconds: 3600 },
    { audiences: ["admin"] }
  ]) {
    assert.equal((await issue("owner", { ...scope, ...addition })).status, 400);
  }
});

test("current CourseService policy: no platform bypass; assignment/enrollment/member/tenant/course changes apply to an existing reference", async () => {
  for (const name of ["owner", "manager", "lecturer", "student", "outsider", "platform", "super"]) {
    const minted = await issue(name);
    assert.equal(minted.status, 201);
    const result = await check(minted.body.data.actorDelegation);
    assert.equal(result.status, ["outsider", "platform", "super"].includes(name) ? 403 : 200);
  }
  const ref = (await issue("student")).body.data.actorDelegation;
  const changes = [
    [
      "tenant_memberships",
      { userId: users.student._id, tenantId: new mongoose.Types.ObjectId(scope.tenantId) },
      { status: "revoked" },
      { status: "active" }
    ],
    [
      "course_enrollments",
      { userId: users.student._id, courseId: new mongoose.Types.ObjectId(scope.courseId) },
      { status: "dropped" },
      { status: "active" }
    ],
    [
      "tenants",
      { _id: new mongoose.Types.ObjectId(scope.tenantId) },
      { status: "suspended" },
      { status: "active" }
    ],
    [
      "courses",
      { _id: new mongoose.Types.ObjectId(scope.courseId) },
      { status: "archived" },
      { status: "active" }
    ],
    [
      "courses",
      { _id: new mongoose.Types.ObjectId(scope.courseId) },
      { deleted: true },
      { deleted: false }
    ]
  ] as const;
  for (const [collection, filter, patch, restore] of changes) {
    try {
      await tenantDb.collection(collection).updateOne(filter, { $set: patch });
      const denied = await check(ref, "document");
      assert.equal(denied.status, 403);
      assert.equal(denied.body.error.errorCode, "COURSE_ACCESS_DENIED");
    } finally {
      await tenantDb.collection(collection).updateOne(filter, { $set: restore });
    }
    assert.equal((await check(ref)).status, 200);
  }
  const lecturerRef = (await issue("lecturer")).body.data.actorDelegation;
  const assignment = await tenantDb
    .collection("lecturer_assignments")
    .findOne({ userId: users.lecturer._id });
  await tenantDb.collection("lecturer_assignments").deleteOne({ _id: assignment!._id });
  try {
    assert.equal((await check(lecturerRef, "document")).status, 403);
  } finally {
    await tenantDb.collection("lecturer_assignments").insertOne(assignment!);
  }
});

test("Auth live actor status/version, grant expiry/revoke and JWT expiry cap are enforced without cookies downstream", async () => {
  const ref = (await issue("student")).body.data.actorDelegation;
  for (const [patch, restore] of [
    [{ status: "inactive" }, { status: "active" }],
    [{ deleted: true }, { deleted: false }],
    [{ authVersion: 1 }, { authVersion: 0 }]
  ]) {
    try {
      await authDb
        .collection("accounts-admin")
        .updateOne({ _id: users.student._id }, { $set: patch });
      assert.equal((await check(ref)).body.error.errorCode, "ACTOR_SESSION_INVALID");
    } finally {
      await authDb
        .collection("accounts-admin")
        .updateOne({ _id: users.student._id }, { $set: restore });
    }
  }
  const headers = { Authorization: "Bearer " + credentials.chat, "X-Actor-Delegation": ref };
  assert.equal(
    (await request(authUrl, "/internal/actor-delegations/revoke", {}, headers)).status,
    200
  );
  assert.equal((await check(ref)).body.error.errorCode, "ACTOR_DELEGATION_INVALID");
  assert.equal(
    (await request(authUrl, "/internal/actor-delegations/revoke", {}, headers)).status,
    200
  );
  const expiring = (await issue("student")).body.data.actorDelegation;
  await authDb
    .collection("actor_delegations")
    .updateOne(
      { referenceHash: createHash("sha256").update(expiring).digest("hex") },
      { $set: { expiresAt: new Date(Date.now() - 1) } }
    );
  assert.equal((await check(expiring)).body.error.errorCode, "ACTOR_DELEGATION_INVALID");
  const decoded = jwt.decode(sessions.student.cookie.slice("tokenAdmin=".length));
  const exp = Math.floor(Date.now() / 1000) + 10;
  const shortToken = jwt.sign({ ...decoded, exp }, jwtSecret, { algorithm: "HS256" });
  const short = await issue("student", scope, { Cookie: "tokenAdmin=" + shortToken });
  assert.equal(short.status, 201);
  assert.equal(Date.parse(short.body.data.expiresAt), exp * 1000);
  const referenceBeforeRotation = (await issue("owner")).body.data.actorDelegation;
  const rotatedAuth = await startService("auth-service", {
    JWT_SECRET: "rotated-actor-jwt-secret-at-least-32-characters"
  });
  const afterRotation = await request(
    rotatedAuth,
    "/internal/actor-delegations/introspect",
    { ...scope, audience: "document" },
    {
      Authorization: "Bearer " + credentials.authTenant,
      "X-Actor-Delegation": referenceBeforeRotation
    }
  );
  assert.equal(afterRotation.status, 403);
  assert.equal(afterRotation.body.error.errorCode, "ACTOR_SESSION_INVALID");
});

test("Tenant uses its Auth credential, derived audience, no cookie forwarding, and stable fail-closed dependency codes", async () => {
  const ref = (await issue("owner")).body.data.actorDelegation;
  const failure = (code: string) => ({
    successful: false,
    data: null,
    error: { errorCode: code, errorMessage: "denied", fieldErrors: {} }
  });
  for (const [status, payload, code] of [
    [401, failure("SERVICE_CREDENTIAL_INVALID"), "AUTH_SERVICE_CREDENTIAL_INVALID"],
    [503, failure("INTERNAL_ERROR"), "AUTH_DEPENDENCY_UNAVAILABLE"],
    [200, {}, "AUTH_RESPONSE_INVALID"]
  ] as const) {
    upstreamStatus = status;
    upstreamPayload = payload;
    const result = await check(
      ref,
      "document",
      scope,
      { Cookie: sessions.owner.cookie },
      faultTenant
    );
    assert.equal(result.status, 503);
    assert.equal(result.body.error.errorCode, code);
  }
  assert.equal(forwardedCookie, undefined);
  assert.equal(forwardedCredential, "Bearer " + credentials.authTenant);
  assert.equal(forwardedAudience, "document");
  upstreamStatus = 200;
  upstreamPayload = {
    successful: true,
    error: null,
    data: {
      actorId: String(users.owner._id),
      ...otherScope,
      audience: "document",
      expiresAt: new Date(Date.now() + 60000).toISOString()
    }
  };
  assert.equal(
    (await check(ref, "document", scope, {}, faultTenant)).body.error.errorCode,
    "AUTH_RESPONSE_INVALID"
  );
  upstreamPayload = "not-json";
  assert.equal(
    (await check(ref, "document", scope, {}, faultTenant)).body.error.errorCode,
    "AUTH_RESPONSE_INVALID"
  );
  upstreamStatus = 401;
  assert.equal(
    (await check(ref, "document", scope, {}, faultTenant)).body.error.errorCode,
    "AUTH_SERVICE_CREDENTIAL_INVALID"
  );
  upstreamStatus = 200;
  upstreamPayload = {
    successful: true,
    error: null,
    data: {
      actorId: String(users.owner._id),
      ...scope,
      audience: "document",
      expiresAt: new Date(Date.now() - 1).toISOString()
    }
  };
  const expiredInTransit = await check(ref, "document", scope, {}, faultTenant);
  assert.equal(expiredInTransit.status, 403);
  assert.equal(expiredInTransit.body.error.errorCode, "ACTOR_DELEGATION_INVALID");
  // Both otherwise-valid and expired late bodies are infrastructure failures.
  for (const expiresAt of [new Date(Date.now() + 60000).toISOString(), new Date(Date.now() - 1).toISOString()]) {
    upstreamPayload = { ...upstreamPayload as object, data: { actorId: String(users.owner._id),
      ...scope, audience: "document", expiresAt } };
    upstreamBodyDelayMs = 3500;
    const timedOut = await check(ref, "document", scope, {}, faultTenant);
    upstreamBodyDelayMs = 0;
    assert.equal(timedOut.status, 503);
    assert.equal(
      timedOut.body.error.errorCode,
      "AUTH_DEPENDENCY_UNAVAILABLE",
      "Body timeout is transport failure, not malformed JSON or browser logout"
    );
  }
  await new Promise<void>((done) => upstream.close(() => done()));
  assert.equal(
    (await check(ref, "retrieval", scope, {}, faultTenant)).body.error.errorCode,
    "AUTH_DEPENDENCY_UNAVAILABLE"
  );
});

test("Tenant rejects an overdue Auth response even before the abort timer can run", async (t) => {
  const { ActorDelegationService } = await import("../services/tenant-service/services/actor-delegation.service");
  const { CourseService } = await import("../services/tenant-service/services/course.service");
  const { performance } = await import("node:perf_hooks");
  const originalUrl = process.env.AUTH_SERVICE_URL;
  process.env.AUTH_SERVICE_URL = "http://fixture.invalid";
  let now = 0;
  let aclCalled = false;
  t.mock.method(performance, "now", () => now);
  t.mock.method(CourseService, "canAccessCourse", async () => { aclCalled = true; return true; });
  try {
    for (const mode of ["headers", "body", "malformed-body"]) {
      now = 0;
      const fetchMock = t.mock.method(globalThis, "fetch", async () => {
        if (mode === "headers") now = 3001;
        return { status: mode === "headers" ? 401 : 200, ok: mode !== "headers", json: async () => {
          now = 3001;
          if (mode === "malformed-body") throw new SyntaxError("partial JSON");
          return { successful: true, error: null, data: { ...scope, actorId: String(users.owner._id),
            audience: "document", expiresAt: new Date(Date.now() - 1).toISOString() } };
        } } as Response;
      });
      await assert.rejects(ActorDelegationService.authorize("ad1_" + "a".repeat(43), scope, "document"),
        (error: any) => error.status === 503 && error.errorCode === "AUTH_DEPENDENCY_UNAVAILABLE");
      fetchMock.mock.restore();
    }
    assert.equal(aclCalled, false, "Never authorize a late response");
  } finally {
    if (originalUrl === undefined) delete process.env.AUTH_SERVICE_URL;
    else process.env.AUTH_SERVICE_URL = originalUrl;
    t.mock.restoreAll();
  }
});

test("integrated sessions: single revoke, logout, logout-all, expiry and membership API revoke invalidate existing actor references", async () => {
  await authDb.collection("rate_limits").deleteMany({});
  const actorId = new mongoose.Types.ObjectId();
  const email = "delegated-session-revocation@example.com";
  await authDb.collection("accounts-admin").insertOne({ ...users.student, _id: actorId, email });
  const member = await tenantDb.collection("tenant_memberships").insertOne({
    tenantId: new mongoose.Types.ObjectId(scope.tenantId),
    userId: actorId,
    role: "student",
    status: "active",
    deleted: false
  });
  await tenantDb.collection("course_enrollments").insertOne({
    tenantId: new mongoose.Types.ObjectId(scope.tenantId),
    courseId: new mongoose.Types.ObjectId(scope.courseId),
    userId: actorId,
    status: "active"
  });
  const login = async () => {
    const signedIn = await request(
      authUrl,
      "/api/v1/auth/login",
      { email, password },
      { Origin: origin }
    );
    assert.equal(signedIn.status, 200);
    return { cookie: signedIn.cookie!, csrfToken: signedIn.body.csrfToken as string };
  };
  const browserHeaders = (session: { cookie: string; csrfToken: string }) => ({
    Origin: origin,
    Cookie: session.cookie,
    "X-CSRF-Token": session.csrfToken
  });
  const mint = async (session: { cookie: string; csrfToken: string }) => {
    const result = await request(authUrl, "/internal/actor-delegations", scope, {
      ...browserHeaders(session),
      Authorization: "Bearer " + credentials.chat
    });
    assert.equal(result.status, 201);
    const ref = result.body.data.actorDelegation as string;
    assert.equal((await check(ref)).status, 200);
    return ref;
  };
  const assertSessionDenied = async (ref: string) => {
    for (const consumer of ["retrieval", "document"] as const) {
      const result = await check(ref, consumer);
      assert.equal(result.status, 403);
      assert.equal(result.body.error.errorCode, "ACTOR_SESSION_INVALID");
    }
    const grant = await authDb.collection("actor_delegations").findOne({
      referenceHash: createHash("sha256").update(ref).digest("hex")
    });
    assert.equal(
      grant?.revokedAt,
      null,
      "Denial must come from live parent-session enforcement, not explicit grant revocation"
    );
    assert.ok(grant!.expiresAt.getTime() > Date.now(), "Reference TTL itself must still be valid");
  };
  const control = (await issue("owner")).body.data.actorDelegation;
  const first = await login(),
    second = await login();
  const firstRef = await mint(first),
    secondRef = await mint(second);
  const sessionList = await request(
    authUrl,
    "/api/v1/auth/sessions",
    undefined,
    browserHeaders(second),
    "GET"
  );
  assert.equal(sessionList.status, 200);
  const secondId = sessionList.body.data.items.find(
    (item: { current: boolean }) => item.current
  ).id;
  const singleRevoke = await request(
    authUrl,
    "/api/v1/auth/sessions/" + secondId,
    undefined,
    browserHeaders(first),
    "DELETE"
  );
  assert.equal(singleRevoke.status, 200);
  await assertSessionDenied(secondRef);
  assert.equal(
    (await check(firstRef)).status,
    200,
    "Other session of the same actor remains valid"
  );
  assert.equal((await check(control)).status, 200, "Other actor remains valid");

  assert.equal(
    (await request(authUrl, "/api/v1/auth/logout", {}, browserHeaders(first))).status,
    200
  );
  await assertSessionDenied(firstRef);
  assert.equal(
    (
      await request(authUrl, "/internal/actor-delegations", scope, {
        ...browserHeaders(first),
        Authorization: "Bearer " + credentials.chat
      })
    ).body.error.errorCode,
    "SESSION_INVALID",
    "Revoked parent cannot mint a new reference"
  );

  const third = await login(),
    fourth = await login();
  const thirdRef = await mint(third),
    fourthRef = await mint(fourth);
  assert.equal(
    (await request(authUrl, "/api/v1/auth/logout-all", { password }, browserHeaders(fourth)))
      .status,
    200
  );
  await assertSessionDenied(thirdRef);
  await assertSessionDenied(fourthRef);
  assert.equal((await check(control)).status, 200);

  const expiringSession = await login();
  const expiringRef = await mint(expiringSession);
  const claims = jwt.decode(expiringSession.cookie.slice("tokenAdmin=".length));
  await authDb.collection("auth_sessions").updateOne(
    {
      userId: actorId,
      tokenIdHash: createHash("sha256").update(claims.jti).digest("hex")
    },
    { $set: { expiresAt: new Date(Date.now() - 1) } }
  );
  await assertSessionDenied(expiringRef);

  const activeSession = await login();
  const activeRef = await mint(activeSession);
  const membershipRevoke = await request(
    tenantUrl,
    `/admin/tenant/${scope.tenantId}/members/${member.insertedId}/revoke`,
    {},
    browserHeaders(sessions.owner),
    "PATCH"
  );
  assert.equal(membershipRevoke.status, 200);
  const liveIdentity = await request(
    authUrl,
    "/internal/actor-delegations/introspect",
    { ...scope, audience: "document" },
    { Authorization: "Bearer " + credentials.authTenant, "X-Actor-Delegation": activeRef }
  );
  assert.equal(liveIdentity.status, 200, "Membership revoke does not revoke the Auth session");
  for (const consumer of ["retrieval", "document"] as const) {
    const result = await check(activeRef, consumer);
    assert.equal(result.status, 403);
    assert.equal(result.body.error.errorCode, "COURSE_ACCESS_DENIED");
  }
  assert.equal((await check(control)).status, 200);
});

test("new parser errors stay shared; existing Auth and cookie-based course authorization remain unchanged", async () => {
  for (const [base, path] of [
    [authUrl, "/internal/actor-delegations"],
    [tenantUrl, "/internal/authorization/actor-delegation"]
  ]) {
    const result = await fetch(base + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{"
    });
    assert.equal(result.status, 400);
    assert.equal(((await result.json()) as any).error.errorCode, "VALIDATION_FAILED");
  }
  const legacy = await request(
    tenantUrl,
    "/internal/authorization/course",
    { courseId: scope.courseId },
    {
      Authorization: "Bearer " + credentials.document,
      Cookie: sessions.owner.cookie
    }
  );
  assert.equal(legacy.status, 200);
  assert.equal(legacy.body.code, "success");
});
