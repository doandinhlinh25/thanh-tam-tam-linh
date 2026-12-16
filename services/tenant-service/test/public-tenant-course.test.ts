import assert from "node:assert/strict";
import { test } from "node:test";
import { once } from "node:events";
import { request as httpRequest } from "node:http";
import express from "express";
import { createPublicTenantCourseRouter } from "../routes/public-tenant-course.route";
import { parsePublicReadRequest } from "../dto/request/public-tenant-course.request";
import { tenantSummary, courseSummary } from "../dto/response/public-tenant-course.response";
import { PublicReadError } from "../exceptions/public-tenant-course.exception";
import { PublicReadBudget, publicReadFailure } from "../helpers/public-tenant-course.helper";
import { ServiceError } from "../helpers/error.helper";
import { PublicTenantCourseService } from "../services/public-tenant-course.service";
import type { AccountIdentity } from "../interfaces/request.interface";

test("raw query validation rejects duplicate, operator, unknown and out-of-bound input", () => {
  for (const query of ["page=0", "page=-1", "page=NaN", "page=1.5", "page=1000001", "limit=101", "limit=0",
    "limit=", "page=1&page=2", "p%61ge=1&page=2", "role=student", "userId=attacker", "page[$gt]=0", "__proto__=x"])
    assert.throws(() => parsePublicReadRequest("tenantList", "/?" + query, []), PublicReadError);
  assert.deepEqual(parsePublicReadRequest("tenantList", "/", []), { operation: "tenantList", page: 1, limit: 20 });
  assert.equal(parsePublicReadRequest("tenantDetail", "/", ["A".repeat(24)]).tenantId, "a".repeat(24));
  for (const id of ["invalid", "a".repeat(23), "%ZZ", "%2F", "a".repeat(25)])
    assert.throws(() => parsePublicReadRequest("tenantDetail", "/", [id]), PublicReadError);
  assert.throws(() => parsePublicReadRequest("tenantDetail", "/?page=1", ["a".repeat(24)]), PublicReadError);
  assert.equal(parsePublicReadRequest("courseList", "/?search=%20%20CS%20&status=archived", ["a".repeat(24)]).search, "CS");
  assert.throws(() => parsePublicReadRequest("courseList", "/?search=" + "x".repeat(101), ["a".repeat(24)]), PublicReadError);
});

test("DTO projections drop Mongo/private fields and refuse corrupt stored metadata", () => {
  const row = { _id: "a".repeat(24), tenantId: "b".repeat(24), name: "Name", code: "CS101", status: "active",
    role: "student", createdAt: new Date("2026-12-11T00:00:00Z"), updatedAt: new Date("2026-12-11T00:00:00Z"),
    quota: { secret: true }, createdBy: "private", __v: 8, lecturers: [{ userId: "other" }] };
  assert.deepEqual(Object.keys(tenantSummary(row)).sort(), ["id", "code", "name", "description", "status", "role", "createdAt", "updatedAt"].sort());
  assert.deepEqual(Object.keys(courseSummary(row)).sort(), ["id", "tenantId", "code", "name", "description", "status", "createdAt", "updatedAt"].sort());
  assert.equal(tenantSummary(row).createdAt, "2026-12-11T00:00:00Z");
  for (const patch of [{ createdAt: null }, { updatedAt: new Date(NaN) }, { name: null }, { description: {} }, { _id: "other" }])
    assert.throws(() => tenantSummary({ ...row, ...patch }));
  assert.throws(() => tenantSummary({ ...row, role: "platform_admin" }));
});

test("error mapping never treats upstream credential/network failures as a user logout", () => {
  assert.equal(publicReadFailure(new ServiceError("secret", 401, "SESSION_INVALID")).code, "SESSION_INVALID");
  for (const code of ["AUTH_SERVICE_UNAVAILABLE", "AUTH_SERVICE_CREDENTIAL_INVALID", "AUTH_RESPONSE_INVALID"])
    assert.equal(publicReadFailure(new ServiceError("secret", 503, code)).code, code);
  assert.equal(publicReadFailure(new ServiceError("secret", 401, "SERVICE_CREDENTIAL_INVALID")).code, "AUTH_RESPONSE_INVALID");
  assert.equal(publicReadFailure(new Error("mongodb://secret")).code, "INTERNAL_ERROR");
  const budget = new PublicReadBudget();
  assert.ok(budget.remaining() <= 8000);
  budget.cancel();
  assert.throws(() => budget.remaining(), PublicReadError);
  budget.close();
});

test("final Auth session/CSRF binding changes cannot return previously read data (adapter doubles)", async () => {
  const identity: AccountIdentity = { id: "a".repeat(24), email: "fixture@example.com", fullName: "Fixture",
    platformRole: "user", tokenId: "b".repeat(43), csrfHash: "c".repeat(64) };
  for (const changed of [{ tokenId: "d".repeat(43) }, { csrfHash: "e".repeat(64) }]) {
    let authentications = 0, snapshots = 0;
    const service = new PublicTenantCourseService(async () => ++authentications === 1 ? identity : { ...identity, ...changed },
      async () => { snapshots++; return { rows: [], total: 0 }; });
    const budget = new PublicReadBudget();
    try {
      await assert.rejects(service.read("fixture=only", budget, () => parsePublicReadRequest("tenantList", "/", [])),
        { code: "AUTH_RESPONSE_INVALID" });
      assert.equal(authentications, 2); assert.equal(snapshots, 1);
    } finally { budget.close(); }
  }
});

test("failure of the final snapshot cannot fall back to an initial empty success (adapter doubles)", async () => {
  const identity: AccountIdentity = { id: "a".repeat(24), email: "fixture@example.com", fullName: "Fixture",
    platformRole: "user", tokenId: "b".repeat(43), csrfHash: "c".repeat(64) };
  let snapshots = 0;
  const service = new PublicTenantCourseService(async () => identity, async () => {
    if (++snapshots === 2) throw new PublicReadError("DEPENDENCY_UNAVAILABLE");
    return { rows: [], total: 0 };
  });
  const budget = new PublicReadBudget();
  try {
    await assert.rejects(service.read("fixture=only", budget, () => parsePublicReadRequest("tenantList", "/", [])),
      { code: "DEPENDENCY_UNAVAILABLE" });
    assert.equal(snapshots, 2);
  } finally { budget.close(); }
});

test("public router isolates errors/CORS/HEAD/methods from existing routes", async () => {
  let calls = 0;
  const app = express();
  app.use(createPublicTenantCourseRouter((req, res) => {
    calls++;
    parsePublicReadRequest(res.locals.publicReadOperation, req.originalUrl, res.locals.publicReadSegments);
    if (req.get("x-fault")) throw new Error("never expose secret");
    res.json({ successful: true, data: { operation: res.locals.publicReadOperation }, error: null });
  }, ["https://allowed.example"]));
  app.use((_req, res) => res.status(404).json({ code: "legacy" }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + (server.address() as { port: number }).port;
  try {
    const head = await fetch(base + "/api/v1/tenants", { method: "HEAD" });
    assert.equal(head.status, 200); assert.equal(await head.text(), "");
    const denied = await fetch(base + "/api/v1/tenants", { method: "DELETE" });
    assert.equal(denied.status, 405); assert.equal(denied.headers.get("allow"), "GET, HEAD, OPTIONS");
    assert.equal((await denied.json() as any).error.errorCode, "METHOD_NOT_ALLOWED");
    const before = calls;
    const options = await fetch(base + "/api/v1/tenants", { method: "OPTIONS", headers: {
      Origin: "https://allowed.example", "Access-Control-Request-Method": "GET" } });
    assert.equal(options.status, 204); assert.equal(calls, before);
    assert.equal(options.headers.get("access-control-allow-origin"), "https://allowed.example");
    assert.equal(options.headers.get("cache-control"), "no-store");
    assert.equal(options.headers.get("set-cookie"), null);
    const badOrigin = await fetch(base + "/api/v1/tenants", { method: "OPTIONS", headers: { Origin: "https://evil.example" } });
    assert.equal(badOrigin.headers.get("access-control-allow-origin"), null);
    assert.equal(badOrigin.status, 204); assert.equal(calls, before);
    const failed = await fetch(base + "/api/v1/tenants", { headers: { "x-fault": "true" } });
    assert.equal(failed.status, 500); assert.equal(failed.headers.get("cache-control"), "no-store");
    assert.ok(!(await failed.text()).includes("secret"));
    for (const path of ["/api/v1/tenants/", "/api/v1/tenants/a/dashboard", "/api/v1/tenants/a/courses/b/extra", "/admin/tenant/list", "/API/v1/tenants"])
      assert.deepEqual(await (await fetch(base + path)).json(), { code: "legacy" });
    const malformed = await fetch(base + "/api/v1/tenants/%ZZ");
    assert.equal(malformed.status, 400);
  } finally { await new Promise<void>((done) => server.close(() => done())); }
});

test("public reads ignore date validators while legacy responses retain conditional semantics", async () => {
  const app = express();
  const lastModified = "Fri, 11 Dec 2026 00:00:00 GMT";
  app.use(createPublicTenantCourseRouter((_req, res) => {
    res.setHeader("Last-Modified", lastModified);
    res.json({ successful: true, data: {}, error: null });
  }, []));
  app.get("/legacy", (_req, res) => { res.setHeader("Last-Modified", lastModified); res.json({ code: "legacy" }); });
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  const base = "http://127.0.0.1:" + (server.address() as { port: number }).port;
  const read = (target: string, headers: Record<string, string>) => new Promise<{ status: number; raw: string }>((done, reject) => {
    const request = httpRequest(base + target, { headers, signal: AbortSignal.timeout(5000) }, (response) => {
      let raw = ""; response.on("data", (part) => { raw += part; }); response.on("error", reject);
      response.on("end", () => done({ status: response.statusCode!, raw }));
    });
    request.on("error", reject); request.end();
  });
  const validators: Record<string, string>[] = [{ "If-Modified-Since": lastModified }, { "If-None-Match": "*" }];
  try {
    for (const headers of validators) {
      const current = await read("/api/v1/tenants", headers);
      assert.equal(current.status, 200); assert.equal(JSON.parse(current.raw).successful, true);
      assert.deepEqual(await read("/legacy", headers), { status: 304, raw: "" });
    }
  } finally { server.closeAllConnections(); await new Promise<void>((done) => server.close(() => done())); }
});
