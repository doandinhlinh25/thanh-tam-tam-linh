const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const YAML = require("yaml");

test("notification contract, private source routes and exact public Kong methods agree", () => {
  const contract = YAML.parse(readFileSync("contracts/openapi/notifications.v1.yaml", "utf8"));
  assert.deepEqual(Object.keys(contract.paths).filter((path) => path.startsWith("/api/v1")), ["/api/v1/notifications", "/api/v1/notifications/{notificationId}"]);
  assert.equal(contract.paths["/api/v1/notifications/{notificationId}"].patch.security[0].csrfToken.length, 0);
  const service = YAML.parse(readFileSync("infrastructure/gateway/kong/kong.yml", "utf8")).services.find((item) => item.name === "notification-inbox-service");
  assert.equal(service.retries, 0);
  const matches = (path, method) => service.routes.some((route) => route.protocols.includes("https") && route.strip_path === false && route.methods.includes(method) && route.paths.some((pattern) => new RegExp("^" + pattern.slice(1)).test(path)));
  assert.ok(matches("/api/v1/notifications", "GET"));
  assert.ok(matches("/api/v1/notifications/" + "a".repeat(64), "PATCH"));
  for (const path of ["/prefix/api/v1/notifications", "/internal/notifications/pending", "/internal/notifications/ack", "/api/v1/notifications/" + "a".repeat(65)])
    for (const method of ["GET", "PATCH", "POST"]) assert.equal(matches(path, method), false);
  assert.equal(matches("/api/v1/notifications", "POST"), false);
  assert.equal(matches("/api/v1/notifications", "PATCH"), false);
});

test("notification flags are default-off and migrations own only additive indexes", async () => {
  const indexes = (await import("../scripts/notification-migrate.mjs")).notificationIndexes;
  assert.deepEqual(Object.keys(indexes.inbox.key), ["recipientUserId", "createdAt", "_id"]);
  assert.deepEqual(Object.keys(indexes.outbox.key), ["sent", "createdAt", "_id"]);
  const config = readFileSync("services/notification-service/.env.example", "utf8");
  assert.match(config, /NOTIFICATIONS_ENABLED=false/);
  assert.match(config, /NOTIFICATION_WORKER_ENABLED=false/);
  for (const example of Object.values(JSON.parse(readFileSync("contracts/examples/notifications.v1.json", "utf8")))) assert.equal(typeof example, "object");
});
