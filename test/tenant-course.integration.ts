import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { once } from "node:events";
import { createServer, request as httpRequest, Server } from "node:http";
import { spawn, ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import mongoose from "mongoose";
import argon2 from "argon2";
import { MongoMemoryReplSet } from "mongodb-memory-server";

const { assertResponse } = createRequire(resolve("package.json"))("./test/helpers/tenant-course-contract.cjs");
const origin = "http://localhost:3000";
const password = "Tenant-course-fixture-only-2026!";
const key = randomBytes(32).toString("hex");
const jwt = randomBytes(32).toString("hex");
const root = resolve(".test-data");
const children: ChildProcess[] = [];
let logs = "";
let directory: string | undefined;
let mongo: MongoMemoryReplSet | undefined;
let authDb: mongoose.Connection | undefined;
let tenantDb: mongoose.Connection | undefined;
let authUrl: string, tenantUrl: string;
let proxy: Server | undefined;
let mode = "normal";
let introspections = 0;
let beforeFinal: (() => Promise<unknown>) | undefined;
const users: Record<string, mongoose.Types.ObjectId> = {};
const sessions: Record<string, { cookie: string; csrf: string }> = {};
const tenantA = new mongoose.Types.ObjectId();
const tenantB = new mongoose.Types.ObjectId();
const unavailable = new mongoose.Types.ObjectId();
const courseIds = Object.fromEntries(["active", "hidden", "draft", "archived", "other", "deleted"].map((name) => [name, new mongoose.Types.ObjectId()]));

async function closeServer(server?: Server) {
  if (server?.listening) {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
}
async function cleanup() {
  for (const child of children) if (child.exitCode === null && child.signalCode === null) {
    const exit = once(child, "exit");
    child.kill();
    const kill = setTimeout(() => child.kill("SIGKILL"), 5000);
    try { await exit; } finally { clearTimeout(kill); }
  }
  await closeServer(proxy);
  await authDb?.close(); await tenantDb?.close();
  await mongo?.stop();
  if (directory) {
    assert.ok(resolve(directory).startsWith(root + sep), "fixture cleanup must stay task-owned");
    await rm(directory, { recursive: true, force: true });
  }
}
async function freePort() {
  const server = createServer(); server.listen(0, "127.0.0.1"); await once(server, "listening");
  const port = (server.address() as { port: number }).port;
  await closeServer(server); return port;
}
async function start(service: string, database: string, authEndpoint = "") {
  const port = await freePort();
  const url = "http://127.0.0.1:" + port;
  const child = spawn(process.execPath, ["--import", "tsx", "index.ts"], {
    cwd: resolve("services", service), stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
    env: { ...process.env, NODE_ENV: "test", PORT: String(port), MONGODB_URI: mongo!.getUri(database),
      JWT_SECRET: jwt, AUTH_TENANT_TOKEN: key, AUTH_SERVICE_URL: authEndpoint, ALLOWED_ORIGINS: origin,
      APP_URL: origin, SUPER_ADMIN_ID: "", SUPER_ADMIN_EMAIL: "", SUPER_ADMIN_PASSWORD: "",
      AUTH_MFA_ENCRYPTION_KEY: randomBytes(32).toString("base64"), AUTH_MFA_KEY_ID: "fixture-key", AUTH_MFA_ISSUER: "Fixture",
      AUTH_REGISTRATION_ENABLED: "false", DASHBOARD_ENABLED: "false" }
  });
  children.push(child);
  child.stdout?.on("data", (data) => { logs = (logs + String(data)).slice(-32768); });
  child.stderr?.on("data", (data) => { logs = (logs + String(data)).slice(-32768); });
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(service + " exited before readiness; logs retained only in fixture memory");
    try { if ((await fetch(url + "/health/ready", { signal: AbortSignal.timeout(1000) })).ok) return url; } catch {}
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(service + " readiness timed out");
}
async function request(base: string, path: string, name?: string, method = "GET", body?: unknown,
  extra: Record<string, string> = {}) {
  const response = await fetch(base + path, { method, headers: { Origin: origin,
    ...(name ? { Cookie: sessions[name].cookie } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...extra },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(12000) });
  const raw = await response.text();
  return { status: response.status, body: raw ? JSON.parse(raw) : null, headers: response.headers, raw };
}
// node:http preserves cache validators without fetch adding Cache-Control: no-cache.
async function conditionalRead(target: string, name: string | undefined, method: string, extra: Record<string, string>) {
  return new Promise<Awaited<ReturnType<typeof request>>>((done, reject) => {
    const request = httpRequest(tenantUrl + target, { method, headers: {
      Origin: origin, ...(name ? { Cookie: sessions[name].cookie } : {}), ...extra
    }, signal: AbortSignal.timeout(12000) }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("error", reject);
      response.on("end", () => {
        try {
          const raw = Buffer.concat(chunks).toString();
          const headers = new Headers();
          for (let index = 0; index < response.rawHeaders.length; index += 2)
            headers.append(response.rawHeaders[index], response.rawHeaders[index + 1]);
          done({ status: response.statusCode!, body: raw ? JSON.parse(raw) : null, headers, raw });
        } catch (error) { reject(error); }
      });
    });
    request.on("error", reject); request.end();
  });
}
async function login(name: string) {
  const response = await request(authUrl, "/api/v1/auth/login", undefined, "POST", { email: name + "@example.com", password });
  assert.equal(response.status, 200, "real Auth login must succeed");
  sessions[name] = { cookie: response.headers.get("set-cookie")!.split(";")[0], csrf: response.body.csrfToken };
}
async function readWithBody(chunked: boolean, name?: string) {
  const body = JSON.stringify({ userId: String(users.owner), tenantId: String(tenantB), role: "tenant_owner" });
  return new Promise<{ status: number; body: unknown }>((done, reject) => {
    const request = httpRequest(tenantUrl + path("courses"), { method: "GET", headers: {
      Origin: origin, ...(name ? { Cookie: sessions[name].cookie } : {}),
      "Content-Type": "application/json", ...(chunked ? { "Transfer-Encoding": "chunked" } : { "Content-Length": String(Buffer.byteLength(body)) })
    }, signal: AbortSignal.timeout(12000) }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("error", reject);
      response.on("end", () => {
        try { done({ status: response.statusCode!, body: JSON.parse(Buffer.concat(chunks).toString()) }); }
        catch (error) { reject(error); }
      });
    });
    request.on("error", reject); request.end(body);
  });
}
function path(kind: string, selectedTenant = tenantA, course = courseIds.active) {
  return "/api/v1/tenants/" + selectedTenant + (kind === "tenant" ? "" : "/courses" + (kind === "course" ? "/" + course : ""));
}
function failure(result: Awaited<ReturnType<typeof request>>, status: number, code: string) {
  assert.equal(result.status, status);
  assertResponse(result.body, "Failure");
  assert.equal(result.body.error.errorCode, code);
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.equal(result.headers.get("set-cookie"), null);
}

before(async () => {
  try {
    await mkdir(root, { recursive: true }); directory = await mkdtemp(join(root, "tenant-course-real-"));
    mongo = await MongoMemoryReplSet.create({ binary: { version: "7.0.24" },
      instanceOpts: [{ dbPath: directory, args: ["--wiredTigerCacheSizeGB", "0.25", "--setParameter", "enableTestCommands=1"] }],
      replSet: { count: 1, storageEngine: "wiredTiger" } });
    authDb = await mongoose.createConnection(mongo.getUri("public_read_auth")).asPromise();
    tenantDb = await mongoose.createConnection(mongo.getUri("public_read_tenant")).asPromise();
    const hash = await argon2.hash(password);
    for (const name of ["owner", "manager", "lecturer", "student", "outsider", "platform", "empty"]) {
      users[name] = new mongoose.Types.ObjectId();
      await authDb.collection("accounts-admin").insertOne({ _id: users[name], fullName: name, email: name + "@example.com",
        password: hash, status: "active", platformRole: name === "platform" ? "platform_admin" : "user", deleted: false, authVersion: 0 });
    }
    const now = new Date("2026-12-11T00:00:00Z");
    await tenantDb.collection("tenants").insertMany([
      { _id: tenantA, code: "a", name: "Tenant A", status: "active", deleted: false, createdAt: now, updatedAt: now, revision: 0 },
      { _id: tenantB, code: "b", name: "Tenant B", status: "active", deleted: false, createdAt: now, updatedAt: now },
      { _id: unavailable, code: "inactive", name: "Hidden tenant", status: "suspended", deleted: false, createdAt: now, updatedAt: now }
    ]);
    await tenantDb.collection("tenant_memberships").insertMany([
      ...Object.entries({ owner: "tenant_owner", manager: "tenant_admin", lecturer: "lecturer", student: "student" }).map(([name, role]) =>
        ({ tenantId: tenantA, userId: users[name], role, status: "active", deleted: false })),
      { tenantId: tenantB, userId: users.outsider, role: "tenant_owner", status: "active", deleted: false },
      { tenantId: tenantB, userId: users.student, role: "lecturer", status: "active", deleted: false },
      { tenantId: unavailable, userId: users.owner, role: "tenant_owner", status: "active", deleted: false }
    ]);
    await tenantDb.collection("courses").insertMany(Object.entries(courseIds).map(([kind, _id]) => ({ _id,
      tenantId: kind === "other" ? tenantB : tenantA, name: "Course " + kind, code: kind.toUpperCase(),
      status: ["draft", "archived"].includes(kind) ? kind : "active", deleted: kind === "deleted", createdAt: now, updatedAt: now,
      search: "private", createdBy: users.owner, __v: 99 })));
    await tenantDb.collection("course_enrollments").insertMany(["active", "draft", "archived"].map((kind) =>
      ({ tenantId: tenantA, courseId: courseIds[kind], userId: users.student, status: "active" })));
    await tenantDb.collection("lecturer_assignments").insertMany(["active", "draft", "archived"].map((kind) =>
      ({ tenantId: tenantA, courseId: courseIds[kind], userId: users.lecturer, assignedBy: users.owner })));
    authUrl = await start("auth-service", "public_read_auth");
    // Fault proxy forwards to real Auth by default. It never replaces successful identity enforcement.
    proxy = createServer(async (req, res) => {
      try {
        const chunks = []; for await (const part of req) chunks.push(part);
        const introspect = req.url === "/internal/auth/introspect";
        if (introspect && ++introspections === 2 && beforeFinal) await beforeFinal();
        if (introspect && mode === "disconnect") { res.destroy(); return; }
        if (introspect && mode !== "normal") {
          res.setHeader("Content-Type", "application/json");
          if (mode === "slow-body") {
            res.flushHeaders();
            const timer = setTimeout(() => res.end("{}"), 7000);
            res.once("close", () => clearTimeout(timer)); return;
          }
          res.statusCode = mode === "credential" ? 401 : mode === "404" ? 404 : mode === "409" ? 409 : 200;
          res.end(mode === "credential" ? JSON.stringify({ code: "error", reasonCode: "SERVICE_CREDENTIAL_INVALID" })
            : mode === "invalid-null" ? "null" : "{}"); return;
        }
        const result = await fetch(authUrl + req.url, { method: req.method,
          headers: { "Content-Type": "application/json", Cookie: req.headers.cookie || "", Authorization: req.headers.authorization || "" },
          body: chunks.length ? Buffer.concat(chunks).toString() : undefined, signal: AbortSignal.timeout(5000) });
        res.statusCode = result.status; res.setHeader("Content-Type", "application/json"); res.end(await result.text());
      } catch { if (!res.destroyed) res.writeHead(503).end("{}"); }
    });
    proxy.listen(0, "127.0.0.1"); await once(proxy, "listening");
    tenantUrl = await start("tenant-service", "public_read_tenant", "http://127.0.0.1:" + (proxy.address() as { port: number }).port);
    for (const name of Object.keys(users)) await login(name);
  } catch (error) { await cleanup(); throw error; }
}, { timeout: 90000 });
after(cleanup);

test("real sessions read tenant membership roles and public DTOs without private Mongo fields", async () => {
  const result = await request(tenantUrl, "/api/v1/tenants", "student");
  assert.equal(result.status, 200); assertResponse(result.body, "TenantList");
  assert.equal(result.body.data.pagination.total, 2);
  const roles = Object.fromEntries(result.body.data.tenants.map((item: any) => [item.id, item.role]));
  assert.deepEqual(roles, { [String(tenantA)]: "student", [String(tenantB)]: "lecturer" });
  const detail = await request(tenantUrl, path("tenant").toUpperCase().replace("/API/V1/TENANTS/", "/api/v1/tenants/"), "student");
  assert.equal(detail.status, 200); assertResponse(detail.body, "TenantDetail");
  const empty = await request(tenantUrl, "/api/v1/tenants", "empty");
  assertResponse(empty.body, "TenantList"); assert.equal(empty.body.data.pagination.total, 0);
  const owner = await request(tenantUrl, "/api/v1/tenants", "owner");
  assert.equal(owner.body.data.pagination.total, 1);
});

test("real Auth/Tenant role matrix filters lists and denies hidden/cross-tenant course details", async () => {
  for (const name of ["owner", "manager", "lecturer", "student"]) {
    const result = await request(tenantUrl, path("courses"), name);
    assert.equal(result.status, 200); assertResponse(result.body, "CourseList");
    assert.equal(result.body.data.pagination.total, ["owner", "manager"].includes(name) ? 4 : 1);
    for (const kind of ["active", "draft", "archived", "hidden", "other", "deleted"]) {
      const response = await request(tenantUrl, path("course", tenantA, courseIds[kind]), name);
      if (kind === "active" || (["owner", "manager"].includes(name) && !["other", "deleted"].includes(kind))) {
        assert.equal(response.status, 200); assertResponse(response.body, "CourseDetail");
        assert.equal(response.body.data.course.tenantId, String(tenantA));
      } else failure(response, 404, "RESOURCE_NOT_FOUND");
    }
  }
  for (const name of ["platform", "outsider", "empty"]) failure(await request(tenantUrl, path("courses"), name), 404, "RESOURCE_NOT_FOUND");
});

test("strict input/auth ordering, filter intersection and denied scope responses follow the contract", async () => {
  failure(await request(tenantUrl, "/api/v1/tenants?limit=0"), 401, "SESSION_INVALID");
  for (const query of ["page=0", "page=1&page=2", "limit=101", "tenantId=" + tenantB, "role=tenant_owner", "page[$gt]=0"])
    failure(await request(tenantUrl, "/api/v1/tenants?" + query, "student"), 400, "VALIDATION_FAILED");
  failure(await request(tenantUrl, "/api/v1/tenants/not-an-id", "student"), 400, "VALIDATION_FAILED");
  const spoof = await request(tenantUrl, path("course", tenantA, courseIds.hidden), "student", "GET", undefined,
    { "X-User-Id": String(users.owner), "X-Tenant-Id": String(tenantB), "X-Role": "tenant_owner" });
  failure(spoof, 404, "RESOURCE_NOT_FOUND");
  const filtered = await request(tenantUrl, path("courses") + "?status=archived", "student");
  assert.equal(filtered.status, 200); assertResponse(filtered.body, "CourseList"); assert.equal(filtered.body.data.pagination.total, 0);
  const missing = await request(tenantUrl, path("tenant", new mongoose.Types.ObjectId()), "student");
  const denied = await request(tenantUrl, path("tenant", tenantA), "outsider");
  assert.deepEqual(missing.body, denied.body); failure(denied, 404, "RESOURCE_NOT_FOUND");
});

test("literal course search handles NUL alone, embedded text and escaped metacharacters on real Mongo", async () => {
  const courses = tenantDb!.collection("courses");
  const nul = new mongoose.Types.ObjectId(), escaped = new mongoose.Types.ObjectId();
  const now = new Date();
  await courses.insertMany([
    { _id: nul, tenantId: tenantA, code: "NUL-CODE\u0000.END", name: "Literal\u0000[CS]", description: "",
      status: "active", deleted: false, createdAt: now, updatedAt: now },
    { _id: escaped, tenantId: tenantA, code: "ESCAPE-CODE", name: "Literal\\x00[CS]", description: "",
      status: "active", deleted: false, createdAt: now, updatedAt: now }
  ]);
  try {
    for (const scenario of [
      { search: "\u0000", id: nul }, { search: "Literal\u0000[CS]", id: nul }, { search: "NUL-CODE\u0000.END", id: nul },
      { search: "Literal\\x00[CS]", id: escaped }, { search: ".*\u0000" }, { search: "missing\u0000text" }
    ]) {
      const target = path("courses") + "?search=" + encodeURIComponent(scenario.search);
      const result = await request(tenantUrl, target, "owner");
      assert.equal(result.status, 200); assertResponse(result.body, "CourseList");
      assert.equal(result.body.data.pagination.total, scenario.id ? 1 : 0);
      assert.deepEqual(result.body.data.courses.map((course: any) => course.id), scenario.id ? [String(scenario.id)] : []);
      const hidden = await request(tenantUrl, target, "student");
      assert.equal(hidden.status, 200); assertResponse(hidden.body, "CourseList");
      assert.equal(hidden.body.data.pagination.total, 0);
    }
    const status = await request(tenantUrl, path("courses") + "?search=%00&status=archived", "owner");
    assert.equal(status.status, 200); assertResponse(status.body, "CourseList"); assert.equal(status.body.data.pagination.total, 0);
    failure(await request(tenantUrl, path("courses") + "?search=%00"), 401, "SESSION_INVALID");
    failure(await request(tenantUrl, path("courses") + "?search=%00", "outsider"), 404, "RESOURCE_NOT_FOUND");
  } finally { await courses.deleteMany({ _id: { $in: [nul, escaped] } }); }
  const recovered = await request(tenantUrl, path("courses"), "owner");
  assert.equal(recovered.status, 200); assert.equal(recovered.body.data.pagination.total, 4);
});

test("HEAD/OPTIONS/no-store and direct unsupported method/body remain isolated from legacy APIs", async () => {
  const head = await request(tenantUrl, path("course"), "student", "HEAD");
  assert.equal(head.status, 200); assert.equal(head.raw, ""); assert.equal(head.headers.get("cache-control"), "no-store");
  const preflight = await request(tenantUrl, path("courses"), undefined, "OPTIONS", undefined, { "Access-Control-Request-Method": "GET" });
  assert.equal(preflight.status, 204); assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
  assert.equal(preflight.headers.get("set-cookie"), null);
  const deniedPreflight = await request(tenantUrl, path("courses"), undefined, "OPTIONS", undefined, { Origin: "https://evil.test" });
  assert.equal(deniedPreflight.status, 204); assert.equal(deniedPreflight.headers.get("access-control-allow-origin"), null);
  failure(await request(tenantUrl, path("courses"), "owner", "POST", { name: "No mutation" }), 405, "METHOD_NOT_ALLOWED");
  const legacy = await request(tenantUrl, "/admin/tenant/" + tenantA + "/courses/list", "student");
  assert.equal(legacy.body.code, "success"); assert.equal(legacy.body.successful, undefined);
  const dashboard = await request(tenantUrl, path("tenant") + "/dashboard", "owner");
  assert.equal(dashboard.status, 403); assert.equal(dashboard.body.reasonCode, "FEATURE_DISABLED");
});

test("all four operations enforce GET-equivalent HEAD errors and preflight avoids Auth and Mongo", async () => {
  const paths = ["/api/v1/tenants", path("tenant"), path("courses"), path("course")];
  for (const target of paths) {
    const get = await request(tenantUrl, target, "student");
    const head = await request(tenantUrl, target, "student", "HEAD");
    assert.equal(get.status, 200); assert.equal(head.status, get.status); assert.equal(head.raw, "");
    for (const header of ["content-type", "content-length", "cache-control", "referrer-policy", "access-control-allow-origin"])
      assert.equal(head.headers.get(header), get.headers.get(header), header);
    for (const scenario of [{ target, name: undefined, status: 401 },
      { target: target + "?unknown=true", name: "student", status: 400 },
      ...(target === "/api/v1/tenants" ? [] : [{ target, name: "outsider", status: 404 }])]) {
      const result = await request(tenantUrl, scenario.target, scenario.name, "HEAD");
      assert.equal(result.status, scenario.status); assert.equal(result.raw, "");
      assert.equal(result.headers.get("cache-control"), "no-store"); assert.equal(result.headers.get("set-cookie"), null);
    }
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const result = await request(tenantUrl, target, "owner", method, { name: "No mutation" });
      failure(result, 405, "METHOD_NOT_ALLOWED"); assert.equal(result.headers.get("allow"), "GET, HEAD, OPTIONS");
    }
  }
  const admin = tenantDb!.db!.admin();
  await admin.command({ configureFailPoint: "failCommand", mode: { times: 1 }, data: { failCommands: ["aggregate"], errorCode: 2 } });
  try {
    mode = "credential";
    const before = introspections;
    for (const target of paths) {
      const allowed = await request(tenantUrl, target, undefined, "OPTIONS", undefined, { "Access-Control-Request-Method": "GET" });
      assert.equal(allowed.status, 204); assert.equal(allowed.raw, "");
      assert.equal(allowed.headers.get("cache-control"), "no-store"); assert.equal(allowed.headers.get("set-cookie"), null);
      assert.equal(allowed.headers.get("access-control-allow-origin"), origin);
      assert.equal(allowed.headers.get("access-control-allow-credentials"), "true");
      assert.equal(allowed.headers.get("access-control-allow-methods"), "GET,HEAD,OPTIONS");
      const denied = await request(tenantUrl, target, undefined, "OPTIONS", undefined, { Origin: "https://evil.test" });
      assert.equal(denied.status, 204); assert.equal(denied.headers.get("access-control-allow-origin"), null);
    }
    assert.equal(introspections, before, "preflight must not call Auth, even while its credential fails");
    mode = "normal";
    // The aggregate failure is still pending: preflight did not read the Tenant database either.
    failure(await request(tenantUrl, "/api/v1/tenants", "student"), 503, "DEPENDENCY_UNAVAILABLE");
  } finally {
    mode = "normal";
    await admin.command({ configureFailPoint: "failCommand", mode: "off" });
  }
  assert.equal((await request(tenantUrl, path("course"), "student")).status, 200);
});

test("conditional validators preserve authenticated envelopes and HEAD status on all four reads", async () => {
  const operations = [["/api/v1/tenants", "TenantList"], [path("tenant"), "TenantDetail"],
    [path("courses"), "CourseList"], [path("course"), "CourseDetail"]];
  for (const [target, schema] of operations) {
    const initial = await conditionalRead(target, "student", "GET", {});
    assert.equal(initial.status, 200); assertResponse(initial.body, schema);
    assert.ok(initial.headers.get("etag"));
    for (const validator of [initial.headers.get("etag")!, '"nonmatching-fixture"', "*"]) {
      const headers = { "If-None-Match": validator };
      const before = introspections;
      const get = await conditionalRead(target, "student", "GET", headers);
      assert.equal(get.status, 200); assertResponse(get.body, schema); assert.deepEqual(get.body, initial.body);
      const head = await conditionalRead(target, "student", "HEAD", headers);
      assert.equal(head.status, 200); assert.equal(head.raw, "");
      assert.equal(introspections - before, 4, "both requests must still verify Auth twice");
      for (const response of [get, head]) {
        assert.equal(response.headers.get("cache-control"), "no-store");
        assert.equal(response.headers.get("set-cookie"), null);
      }
      failure(await conditionalRead(target, undefined, "GET", headers), 401, "SESSION_INVALID");
      const anonymousHead = await conditionalRead(target, undefined, "HEAD", headers);
      assert.equal(anonymousHead.status, 401); assert.equal(anonymousHead.raw, "");
      if (schema !== "TenantList") {
        failure(await conditionalRead(target, "outsider", "GET", headers), 404, "RESOURCE_NOT_FOUND");
        const deniedHead = await conditionalRead(target, "outsider", "HEAD", headers);
        assert.equal(deniedHead.status, 404); assert.equal(deniedHead.raw, "");
      }
    }
  }
});

test("dependency credential, invalid body, disconnect and body timeout are never SESSION_INVALID", async () => {
  try {
    for (const [fault, code] of [["credential", "AUTH_SERVICE_CREDENTIAL_INVALID"], ["invalid", "AUTH_RESPONSE_INVALID"],
      ["invalid-null", "AUTH_RESPONSE_INVALID"],
      ["404", "AUTH_RESPONSE_INVALID"], ["409", "AUTH_RESPONSE_INVALID"], ["disconnect", "AUTH_SERVICE_UNAVAILABLE"], ["slow-body", "AUTH_SERVICE_UNAVAILABLE"]]) {
      mode = fault;
      failure(await request(tenantUrl, "/api/v1/tenants", "student"), 503, code);
    }
  } finally { mode = "normal"; }
  assert.equal((await request(tenantUrl, "/api/v1/tenants", "student")).status, 200);
});

test("GET JSON/chunked bodies cannot supply identity or scope and remain behind authentication", async () => {
  for (const chunked of [false, true]) {
    const anonymous = await readWithBody(chunked);
    assert.equal(anonymous.status, 401); assertResponse(anonymous.body, "Failure");
    const authenticated = await readWithBody(chunked, "student");
    assert.equal(authenticated.status, 400); assertResponse(authenticated.body, "Failure");
    assert.equal((authenticated.body as any).error.errorCode, "VALIDATION_FAILED");
  }
  failure(await request(tenantUrl, path("course", tenantA, courseIds.hidden), "student"), 404, "RESOURCE_NOT_FOUND");
});

test("a real Tenant database command failure returns dependency 503 and then recovers", async () => {
  const admin = tenantDb!.db!.admin();
  await admin.command({ configureFailPoint: "failCommand", mode: { times: 1 }, data: { failCommands: ["aggregate"], errorCode: 2 } });
  try { failure(await request(tenantUrl, "/api/v1/tenants", "student"), 503, "DEPENDENCY_UNAVAILABLE"); }
  finally { await admin.command({ configureFailPoint: "failCommand", mode: "off" }); }
  const recovered = await request(tenantUrl, "/api/v1/tenants", "student");
  assert.equal(recovered.status, 200); assertResponse(recovered.body, "TenantList");
  assert.equal(recovered.body.data.pagination.total, 2);
});

test("a committed session revoke is checked again in flight using real Auth", async () => {
  introspections = 0;
  beforeFinal = () => request(authUrl, "/api/v1/auth/logout", "empty", "POST", undefined, { "X-CSRF-Token": sessions.empty.csrf });
  try { failure(await request(tenantUrl, "/api/v1/tenants", "empty"), 401, "SESSION_INVALID"); }
  finally { beforeFinal = undefined; }
  failure(await request(tenantUrl, "/api/v1/tenants", "empty"), 401, "SESSION_INVALID");
});

test("in-flight Tenant/enrollment revocation uses a fresh query after real Auth recheck", async () => {
  introspections = 0;
  beforeFinal = () => tenantDb!.collection("course_enrollments").updateOne({ courseId: courseIds.active, userId: users.student }, { $set: { status: "dropped" } });
  try { failure(await request(tenantUrl, path("course"), "student"), 404, "RESOURCE_NOT_FOUND"); }
  finally { beforeFinal = undefined; await tenantDb!.collection("course_enrollments").updateOne({ courseId: courseIds.active, userId: users.student }, { $set: { status: "active" } }); }
  introspections = 0;
  beforeFinal = () => tenantDb!.collection("tenant_memberships").updateOne({ tenantId: tenantA, userId: users.student }, { $set: { status: "revoked" } });
  try {
    const result = await request(tenantUrl, "/api/v1/tenants", "student");
    assert.equal(result.status, 200); assertResponse(result.body, "TenantList");
    assert.equal(result.body.data.pagination.total, 1); assert.equal(result.body.data.tenants[0].id, String(tenantB));
    failure(await request(tenantUrl, path("courses"), "student"), 404, "RESOURCE_NOT_FOUND");
  } finally { beforeFinal = undefined; await tenantDb!.collection("tenant_memberships").updateOne({ tenantId: tenantA, userId: users.student }, { $set: { status: "active" } }); }
});

test("inactive/deleted tenants and inactive/revoked/deleted or unknown-role memberships disappear from rows and totals", async () => {
  const tenants = tenantDb!.collection("tenants");
  const members = tenantDb!.collection("tenant_memberships");
  const member = { tenantId: tenantA, userId: users.student };
  const scenarios = [
    { collection: tenants, selector: { _id: tenantA }, changes: { status: "inactive" }, restore: { status: "active" } },
    { collection: tenants, selector: { _id: tenantA }, changes: { status: "suspended" }, restore: { status: "active" } },
    { collection: tenants, selector: { _id: tenantA }, changes: { deleted: true }, restore: { deleted: false } },
    { collection: members, selector: member, changes: { status: "inactive" }, restore: { status: "active" } },
    { collection: members, selector: member, changes: { status: "revoked" }, restore: { status: "active" } },
    { collection: members, selector: member, changes: { deleted: true }, restore: { deleted: false } },
    { collection: members, selector: member, changes: { role: "unrecognized" }, restore: { role: "student" } }
  ];
  for (const scenario of scenarios) {
    await scenario.collection.updateOne(scenario.selector, { $set: scenario.changes });
    try {
      const result = await request(tenantUrl, "/api/v1/tenants", "student");
      assert.equal(result.status, 200); assertResponse(result.body, "TenantList");
      assert.equal(result.body.data.pagination.total, 1);
      assert.deepEqual(result.body.data.tenants.map((item: any) => item.id), [String(tenantB)]);
      failure(await request(tenantUrl, path("tenant"), "student"), 404, "RESOURCE_NOT_FOUND");
      failure(await request(tenantUrl, path("courses"), "student"), 404, "RESOURCE_NOT_FOUND");
    } finally { await scenario.collection.updateOne(scenario.selector, { $set: scenario.restore }); }
  }
});

test("real-session reads recheck role, assignment, course status and tenant state changed in flight", async () => {
  const assignments = tenantDb!.collection("lecturer_assignments");
  const assignment = { tenantId: tenantA, courseId: courseIds.active, userId: users.lecturer };
  const manager = { tenantId: tenantA, userId: users.manager };
  const scenarios = [
    { name: "manager", change: () => tenantDb!.collection("tenant_memberships").updateOne(manager, { $set: { role: "student" } }),
      restore: () => tenantDb!.collection("tenant_memberships").updateOne(manager, { $set: { role: "tenant_admin" } }) },
    { name: "lecturer", change: () => assignments.deleteOne(assignment),
      restore: () => assignments.insertOne({ ...assignment, assignedBy: users.owner }) },
    { name: "student", change: () => tenantDb!.collection("courses").updateOne({ _id: courseIds.active }, { $set: { status: "archived" } }),
      restore: () => tenantDb!.collection("courses").updateOne({ _id: courseIds.active }, { $set: { status: "active" } }) },
    { name: "owner", change: () => tenantDb!.collection("tenants").updateOne({ _id: tenantA }, { $set: { status: "suspended" } }),
      restore: () => tenantDb!.collection("tenants").updateOne({ _id: tenantA }, { $set: { status: "active" } }) }
  ];
  for (const scenario of scenarios) {
    introspections = 0; beforeFinal = scenario.change;
    try {
      failure(await request(tenantUrl, path("course"), scenario.name), 404, "RESOURCE_NOT_FOUND");
      failure(await request(tenantUrl, path("course"), scenario.name), 404, "RESOURCE_NOT_FOUND");
    } finally { beforeFinal = undefined; await scenario.restore(); }
    assert.equal((await request(tenantUrl, path("course"), scenario.name)).status, 200);
  }
});

test("service output never logs session cookies, fixture secrets or account passwords", () => {
  for (const value of [password, key, jwt, ...Object.values(sessions).map((session) => session.cookie)]) assert.ok(!logs.includes(value));
});
