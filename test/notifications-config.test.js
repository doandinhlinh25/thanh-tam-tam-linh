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
  assert.match(config, /NOTIFICATION_DOCUMENT_DELETED_ENABLED=false/);
  const deployment = YAML.parse(readFileSync("services/notification-service/compose.yaml", "utf8"));
  assert.equal(deployment.services["notification-service"].environment.NOTIFICATION_DOCUMENT_DELETED_ENABLED, "${NOTIFICATION_DOCUMENT_DELETED_ENABLED:-false}");
  for (const example of Object.values(JSON.parse(readFileSync("contracts/examples/notifications.v1.json", "utf8")))) assert.equal(typeof example, "object");
});

test("document deletion producer, context and public contract share the canonical kind", () => {
  const contract = YAML.parse(readFileSync("contracts/openapi/notifications.v1.yaml", "utf8"));
  const kinds = ["document.completed", "document.failed", "document.deleted", "tenant.invitation"];
  assert.deepEqual(contract.components.schemas.Event.properties.kind.enum, kinds);
  assert.deepEqual(contract.components.schemas.Notification.properties.type.enum, kinds);
  assert.deepEqual(contract.paths["/internal/notifications/context"].post.requestBody.content["application/json"].schema.properties.resources.items.properties.kind.enum, kinds);
  assert.equal(contract["x-document-deleted-visibility"].default, false);
  assert.equal(contract["x-document-deleted-visibility"].environmentVariable, "NOTIFICATION_DOCUMENT_DELETED_ENABLED");
  const producer = readFileSync("services/document-service/src/main/java/com/linh/document/services/business/NotificationOutbox.java", "utf8");
  assert.match(producer, /case "DELETED" -> "document.deleted"/);
  const examples = JSON.parse(readFileSync("contracts/examples/notifications.v1.json", "utf8"));
  assert.equal(examples.deletedDocumentEvent.kind, "document.deleted");
  assert.match(examples.deletedDocumentEvent.courseId, /^[a-f0-9]{24}$/);
  assert.equal(examples.deletedDocumentNotification.type, "document.deleted");
  assert.equal(examples.deletedDocumentNotification.message, "Tài liệu đã được xóa");
});
