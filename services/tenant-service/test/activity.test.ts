import test, { mock } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { createActivityRouter } from "../routes/activity.route";
import { AuthClient } from "../helpers/auth.helper";
import { ActivityService } from "../services/activity.service";
import { parseActivityQuery } from "../dto/request/activity.request";
import { ServiceError } from "../helpers/error.helper";
import { readFileSync } from "node:fs";
import YAML from "yaml";
import { activityActions } from "../configs/activity.config";

test("activity OpenAPI and JSON examples cover exact registered reads and action codes", () => {
  const spec = YAML.parse(readFileSync("contracts/openapi/activity-audit.v1.yaml", "utf8"));
  const examples = JSON.parse(readFileSync("contracts/examples/activity-audit.v1.json", "utf8"));
  assert.deepEqual(spec.components.schemas.Action.enum, [...activityActions]);
  const router = createActivityRouter([]);
  const layers = router.stack as unknown as { route?: { methods: { get?: boolean }; path: string } }[];
  const paths = layers.filter(layer => layer.route?.methods.get).map(layer => layer.route!.path.replace(/:([A-Za-z]+)/g, "{$1}")).sort();
  assert.deepEqual(Object.keys(spec.paths).sort(), paths);
  const event = examples.listResponse.data.items[0];
  assert.deepEqual(Object.keys(event).sort(), [...spec.components.schemas.Event.required].sort());
  for (const path of Object.values(spec.paths) as any[]) assert.ok(path.get.responses["401"] && path.get.responses["403"]);
  function visit(value: any) {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (value && typeof value === "object") {
      if (value.$ref) { let node = spec; for (const part of value.$ref.slice(2).split("/")) node = node[part]; assert.ok(node); }
      Object.values(value).forEach(visit);
    }
  }
  visit(spec);
});

test("activity query requires explicit timezones, strict selectors and bounded windows", () => {
  const at = new Date("2026-12-15T10:00:00Z"), root = "/api/v1/tenants/" + "a".repeat(24) + "/activity";
  const query = parseActivityQuery(root, false, at);
  assert.equal(query.to.toISOString(), at.toISOString()); assert.equal(query.to.getTime() - query.from.getTime(), 30 * 86400000);
  for (const value of ["?from=2026-02-30T00:00:00Z", "?from=2026-12-01T24:00:00Z", "?from=2025-01-01T00:00:00Z", "?from=2026-12-15T10:00:00Z",
    "?page=1e2", "?page=10001", "?q=a&q=b", "?from=2026-12-01T10:00:00", "?courseId=bad", "?q=%00", "?action=unknown"])
    assert.throws(() => parseActivityQuery(root + value, false, at), ServiceError, value);
  assert.equal(parseActivityQuery(root + "?q=.*", false, at).q, ".*");
  assert.throws(() => parseActivityQuery(root + "?page=1", true, at));
});

test("activity response is withheld when membership or session changes after reading", async () => {
  const previous = process.env.ACTIVITY_AUDIT_ENABLED; process.env.ACTIVITY_AUDIT_ENABLED = "true";
  const app = express(); app.use(createActivityRouter(["https://configured-after-import.example"])); const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  const url = "http://127.0.0.1:" + (server.address() as { port: number }).port + "/api/v1/tenants/" + "a".repeat(24) + "/activity";
  const headers = { "X-Tenant-Id": "a".repeat(24), Cookie: "tokenAdmin=fixture" };
  try {
    const preflight = await fetch(url, { method: "OPTIONS", headers: { Origin: "https://configured-after-import.example", "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "X-Tenant-Id" } });
    assert.equal(preflight.status, 204); assert.equal(preflight.headers.get("access-control-allow-origin"), "https://configured-after-import.example");
    mock.method(AuthClient, "getIdentity", async () => ({ id: "b".repeat(24) }));
    let calls = 0;
    mock.method(ActivityService, "scope", async () => { if (++calls > 1) throw new ServiceError("revoked", 403, "ACCESS_DENIED"); return "tenant_owner"; });
    mock.method(ActivityService, "list", async () => ({ items: [{ action: "must-not-leak" }] }));
    const denied = await fetch(url, { headers });
    assert.equal(denied.status, 403); assert.equal(denied.headers.get("cache-control"), "no-store"); assert.ok(!(await denied.text()).includes("must-not-leak"));
    mock.restoreAll();
    let identities = 0;
    mock.method(AuthClient, "getIdentity", async () => ({ id: (++identities === 1 ? "b" : "c").repeat(24) }));
    mock.method(ActivityService, "scope", async () => "tenant_owner");
    mock.method(ActivityService, "export", async () => Buffer.from("must-not-leak"));
    const changed = await fetch(url + "/export", { headers }); assert.equal(changed.status, 403); assert.ok(!(await changed.text()).includes("must-not-leak"));
    assert.equal((await fetch(url, { headers: { ...headers, Cookie: "tokenAdmin=one; tokenAdmin=two" } })).status, 401);
    process.env.ACTIVITY_AUDIT_ENABLED = "false";
    const disabled = await fetch(url, { headers }); assert.equal(disabled.status, 403);
    assert.equal((await disabled.json() as any).reasonCode, "FEATURE_DISABLED");
  } finally {
    mock.restoreAll(); if (previous === undefined) delete process.env.ACTIVITY_AUDIT_ENABLED; else process.env.ACTIVITY_AUDIT_ENABLED = previous;
    server.closeAllConnections(); await new Promise<void>(done => server.close(() => done()));
  }
});
