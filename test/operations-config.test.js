const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const YAML = require("yaml");

test("document version routes stay exact and cleanup remains private, with explicit rollout gates", () => {
  const kong = YAML.parse(readFileSync("infrastructure/gateway/kong/kong.yml", "utf8"));
  const service = kong.services.find((s) => s.name === "document-version-service");
  assert.equal(service.retries, 0); assert.equal(service.read_timeout, 180000);
  const root = `/api/v1/courses/${"a".repeat(24)}/documents/doc-one/versions`;
  const matches = (path, method) => service.routes.some((r) => r.protocols.includes("https") && r.methods.includes(method) && r.paths.some((p) => new RegExp("^" + p.slice(1)).test(path)));
  for (const path of [root, root + "/1", root + "/operations/vop-" + "b".repeat(64)]) assert.ok(matches(path, "GET"));
  for (const path of [root, root + "/1/restore", root + "/1/purge"]) assert.ok(matches(path, "POST"));
  for (const path of ["/prefix" + root, root + "/1/restore/extra", "/internal/document-versions/cleanup/claim", root + "/0", root + "/1/delete"])
    for (const method of ["GET", "POST", "DELETE"]) assert.equal(matches(path, method), false);
  assert.equal(matches(root + "/1/restore", "GET"), false); assert.equal(matches(root + "/1", "POST"), false);
  const props = readFileSync("services/document-service/src/main/resources/application.properties", "utf8");
  for (const name of ["DOCUMENT_VERSIONING_ENABLED", "DOCUMENT_VERSION_SEARCH_FENCE_READY", "DOCUMENT_VERSION_CLEANUP_ENABLED", "DOCUMENT_VERSION_VECTOR_CLEANUP_READY"])
    assert.ok(props.includes("${" + name + ":false}"));
  assert.match(props, /spring.servlet.multipart.resolve-lazily=true/);
  const contract = YAML.parse(readFileSync("contracts/openapi/document-versions.v1.yaml", "utf8"));
  assert.equal(Object.keys(contract.paths).length, 7);
  assert.deepEqual(contract.paths["/internal/document-versions/cleanup/claim"].post.security, [{ cleanupCredential: [] }]);
  JSON.parse(readFileSync("contracts/examples/document-versions.v1.json", "utf8"));
});

test("AI usage report gateway exposes only exact scoped HTTPS reads", () => {
  const kong = YAML.parse(readFileSync("infrastructure/gateway/kong/kong.yml", "utf8"));
  const service = kong.services.find((item) => item.name === "chat-ai-usage-service");
  assert.equal(service.retries, 0);
  assert.equal(service.read_timeout, 25000);
  const matches = (path, method) => service.routes.some((route) => route.protocols.includes("https") && route.strip_path === false && route.methods.includes(method) && route.paths.some((pattern) => new RegExp("^" + pattern.slice(1)).test(path)));
  const path = "/api/v1/tenants/" + "a".repeat(24) + "/ai-usage";
  assert.ok(matches(path, "GET")); assert.equal(matches(path, "POST"), false);
  for (const bad of ["/prefix" + path, path + "/extra", "/internal/reporting/authorize"]) assert.equal(matches(bad, "GET"), false);
  assert.match(readFileSync("services/chat-service/.env.example", "utf8"), /AI_USAGE_REPORTS_ENABLED=false/);
});

test("conversation history utilities expose exact owner API routes without retries", () => {
  const kong = YAML.parse(readFileSync("infrastructure/gateway/kong/kong.yml", "utf8"));
  const service = kong.services.find((s) => s.name === "chat-conversation-library-service");
  assert.equal(service.retries, 0);
  assert.equal(service.read_timeout, 20000);
  const matches = (path, method) => service.routes.some((r) => r.protocols.includes("https") && !r.strip_path && r.methods.includes(method)
    && r.paths.some((p) => new RegExp("^" + p.slice(1)).test(path)));
  assert.ok(matches("/api/v1/conversation-library", "GET"));
  assert.ok(matches("/api/v1/conversation-library/conv-123", "PATCH"));
  assert.ok(matches("/api/v1/conversation-library/conv-123/export", "GET"));
  for (const path of ["/prefix/api/v1/conversation-library", "/api/v1/conversation-library/conv-123/export/extra", "/internal/conversation-library", "/api/v1/conversation-library/" + "a".repeat(129)])
    for (const method of ["GET", "PATCH", "POST", "DELETE"]) assert.equal(matches(path, method), false);
  assert.equal(matches("/api/v1/conversation-library/conv-123/export", "PATCH"), false);
});

test("activity gateway exposes only exact HTTPS history and export reads", () => {
  const kong = YAML.parse(readFileSync("infrastructure/gateway/kong/kong.yml", "utf8"));
  const service = kong.services.find(s => s.name === "tenant-activity-service");
  const route = service.routes[0], pattern = new RegExp("^" + route.paths[0].slice(1));
  const path = "/api/v1/tenants/" + "a".repeat(24) + "/activity";
  assert.deepEqual(route.methods, ["GET", "OPTIONS"]); assert.deepEqual(route.protocols, ["https"]);
  assert.equal(service.retries, 0); assert.equal(route.strip_path, false);
  for (const value of [path, path + "/export", path + "/" + "b".repeat(24)]) assert.ok(pattern.test(value));
  for (const value of ["/prefix" + path, path + "/export/extra", path + "/delete", "/admin/tenant-audit"]) assert.equal(pattern.test(value), false);
});

test("evaluation gateway exposes only scoped management paths and never retries model calls", () => {
  const kong = YAML.parse(readFileSync("infrastructure/gateway/kong/kong.yml", "utf8"));
  const service = kong.services.find((s) => s.name === "chat-evaluation-service");
  assert.equal(service.retries, 0);
  assert.equal(service.read_timeout, 60000);
  const root = "/api/v1/tenants/" + "a".repeat(24);
  const set = "evs-" + "b".repeat(64), run = "evr-" + "c".repeat(64);
  const matches = (path, method) => service.routes.some((r) => r.protocols.includes("https") && r.methods.includes(method)
    && r.paths.some((p) => new RegExp("^" + p.slice(1)).test(path)));
  assert.ok(matches(root + "/evaluation-sets", "POST"));
  assert.ok(matches(root + "/evaluation-sets/" + set, "PUT"));
  assert.ok(matches(root + "/evaluation-sets/" + set + "/runs", "POST"));
  assert.ok(matches(root + "/evaluation-runs/" + run + "/advance", "POST"));
  assert.ok(matches(root + "/evaluation-runs/" + run + "/export", "GET"));
  for (const path of ["/prefix" + root + "/evaluation-sets", root + "/evaluation-runs/" + run + "/advance/extra",
    "/internal/evaluation/run", root + "/evaluation-runs/" + run + "/claim"])
    for (const method of ["GET", "POST", "PUT", "DELETE"]) assert.equal(matches(path, method), false);
  assert.equal(matches(root + "/evaluation-runs/" + run + "/advance", "GET"), false);
});

test("public Tenant reads do not match existing dashboard, feedback or document routes", () => {
  const kong = YAML.parse(readFileSync("infrastructure/gateway/kong/kong.yml", "utf8"));
  const reads = kong.services.find((item) => item.name === "tenant-public-read-service");
  assert.ok(reads, "Public Tenant read entry must remain configured");
  const id = "a".repeat(24);
  for (const path of [`/api/v1/tenants/${id}/dashboard`, `/api/v1/tenants/${id}/feedback`,
    `/api/v1/tenants/${id}/documents`, `/api/v1/courses/${id}/documents`, "/api/v1/auth/me", "/api/v1/personal-documents"])
    for (const route of reads.routes) for (const pattern of route.paths)
      assert.equal(new RegExp("^" + pattern.slice(1)).test(path), false, path);
});

test("operations test pipelines inherit explicit fail-fast bash", () => {
  const workflow = YAML.parse(readFileSync(".github/workflows/backend-operations.yml", "utf8"));
  assert.equal(workflow.defaults.run.shell, "bash");
  for (const job of Object.values(workflow.jobs)) {
    for (const step of job.steps.filter((step) => step.run?.includes("| tee"))) {
      assert.equal(step.shell || job.defaults?.run?.shell || workflow.defaults.run.shell, "bash");
    }
  }
});

test("operations gateway exposes only intended HTTPS read/reprocess routes; worker and internal APIs stay private", () => {
  const kong = YAML.parse(readFileSync("infrastructure/gateway/kong/kong.yml", "utf8"));
  const services = kong.services.filter((item) => ["tenant-reporting-service", "chat-reporting-service", "document-operations-service"].includes(item.name));
  assert.equal(services.length, 3);
  const matches = (path, method) => services.some((service) => service.routes.some((route) => route.methods.includes(method) && route.paths.some((pattern) => new RegExp("^" + pattern.slice(1)).test(path))));
  const tenant = "a".repeat(24), course = "b".repeat(24);
  for (const service of services) {
    assert.equal(service.retries, 0);
    assert.equal(service.plugins, undefined); // service itself verifies actor/current Tenant scope
    for (const route of service.routes) { assert.deepEqual(route.protocols, ["https"]); assert.equal(route.strip_path, false); }
  }
  assert.ok(matches(`/api/v1/tenants/${tenant}/dashboard`, "GET"));
  assert.ok(matches(`/api/v1/tenants/${tenant}/feedback`, "GET"));
  assert.ok(matches(`/api/v1/tenants/${tenant}/feedback/fb-123`, "GET"));
  assert.ok(matches(`/api/v1/courses/${course}/documents`, "GET"));
  assert.ok(matches(`/api/v1/tenants/${tenant}/documents`, "GET"));
  assert.equal(matches(`/api/v1/tenants/${tenant}/documents`, "POST"), false);
  assert.equal(matches(`/api/v1/tenants/${tenant}/documents/extra`, "GET"), false);
  assert.ok(matches(`/api/v1/courses/${course}/documents/document-123/processing`, "GET"));
  assert.ok(matches(`/api/v1/courses/${course}/documents/document-123/reprocess`, "POST"));
  for (const path of ["/internal/reporting/summary", "/internal/reporting/authorize", "/internal/management-actors/issue", "/internal/ingestion/jobs/job/claim", `/api/v1/tenants/${tenant}/dashboard/extra`])
    for (const method of ["GET", "POST", "OPTIONS"]) assert.equal(matches(path, method), false);
  assert.equal(matches(`/api/v1/tenants/${tenant}/feedback`, "POST"), false);
});

test("course deletion and progress share a browser-only authorization contract", () => {
  const spec = YAML.parse(readFileSync("contracts/openapi/document-operations.v1.yaml", "utf8"), { maxAliasCount: 1000 });
  const path = "/api/v1/courses/{courseId}/documents/{documentId}";
  assert.ok(spec.paths[path].get);
  assert.deepEqual(Object.keys(spec.paths[path + "/deletion"]), ["get"]);
  assert.ok(spec.paths[path].delete.responses["202"]);
  for (const [method, operation] of [["DELETE", spec.paths[path].delete], ["GET", spec.paths[path + "/deletion"].get]]) {
    assert.deepEqual(operation.security, [{ sessionCookie: [], csrf: [] }]);
    assert.deepEqual(operation.parameters.filter((p) => p.required).map((p) => p.name),
      method === "DELETE" ? ["courseId", "X-Tenant-Id", "documentId", "Origin"] : ["courseId", "X-Tenant-Id", "documentId"]);
    assert.equal(operation.responses["200"].content["application/json"].schema.$ref,
      "#/components/schemas/CourseDeletionResponse");
  }
});

test("operational migrations are additive and privacy defaults are explicit", async () => {
  const { operationsIndexes } = await import("../scripts/operations-migrate.mjs");
  assert.deepEqual(operationsIndexes.document.course_document_deletions.map((item) => item.key), [
    { state: 1, nextAt: 1, claimUntil: 1 }, { state: 1, recheckAt: 1 }
  ]);
  const retry = operationsIndexes.document.ingestion_attempts.find((item) => item.unique);
  assert.deepEqual(retry.partialFilterExpression, { manual: true });
  assert.deepEqual(Object.keys(retry.key), ["tenantId", "documentId", "requestedBy", "idempotencyKey"]);
  assert.ok(operationsIndexes.chat.feedback.some((item) => item.key.reviewVisible === 1));
  const properties = readFileSync("services/document-service/src/main/resources/application.properties", "utf8");
  assert.match(properties, /document.operations.worker-v2-ready=\$\{DOCUMENT_WORKER_V2_READY:false\}/);
  assert.match(properties, /document.operations.reprocess-enabled=\$\{DOCUMENT_REPROCESS_ENABLED:false\}/);
});

test("personal library routes are exact, owner-private and distinct from personal chat and worker APIs", () => {
  const kong = YAML.parse(readFileSync("infrastructure/gateway/kong/kong.yml", "utf8"));
  const service = kong.services.find((item) => item.name === "personal-document-service");
  assert.equal(service.retries, 0);
  const id = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  const matches = (path, method) => service.routes.some((route) => route.methods.includes(method) && route.paths.some((p) => new RegExp("^" + p.slice(1)).test(path)));
  assert.ok(matches("/api/v1/personal-documents", "POST"));
  for (const path of [`/api/v1/personal-documents/${id}`, `/api/v1/personal-documents/${id}/content`, `/api/v1/personal-documents/${id}/processing`]) assert.ok(matches(path, "GET"));
  assert.ok(matches(`/api/v1/personal-documents/${id}`, "DELETE"));
  for (const path of ["/api/v1/personal-documents/chat", "/internal/authorization/personal-documents", `/internal/personal-documents/${id}/claim`, `/api/v1/personal-documents/${id}/share`])
    for (const method of ["GET", "POST", "DELETE"]) assert.equal(matches(path, method), false);
  const config = readFileSync("services/document-service/src/main/resources/application.properties", "utf8");
  assert.match(config, /document.personal.enabled=\$\{PERSONAL_DOCUMENTS_ENABLED:false\}/);
  assert.match(config, /document.personal.worker-ready=\$\{PERSONAL_DOCUMENT_WORKER_READY:false\}/);
});

test("storage usage gateway is an exact HTTPS read route with no private policy exposure", () => {
  const kong = YAML.parse(readFileSync("infrastructure/gateway/kong/kong.yml", "utf8"));
  const service = kong.services.find(s => s.name === "document-storage-quota");
  assert.equal(service.retries, 0);
  const route = service.routes[0], pattern = new RegExp("^" + route.paths[0].slice(1));
  const path = "/api/v1/tenants/" + "a".repeat(24) + "/storage";
  assert.deepEqual(route.methods, ["GET", "OPTIONS"]);
  assert.deepEqual(route.protocols, ["https"]);
  assert.equal(route.strip_path, false);
  assert.ok(pattern.test(path));
  for (const invalid of ["/prefix" + path, path + "/extra", "/internal/storage/policy", path.replace("a".repeat(24), "wrong")])
    assert.equal(pattern.test(invalid), false);
});


test("course deletion has separate exact HTTPS delete and progress routes", () => {
  const kong = YAML.parse(readFileSync("infrastructure/gateway/kong/kong.yml", "utf8"));
  const service = kong.services.find(s => s.name === "document-operations-service");
  const routes = service.routes.filter(r => ["course-document-delete", "course-document-deletion-status"].includes(r.name));
  assert.equal(routes.length, 2);
  assert.equal(service.host, "document-service"); assert.equal(service.port, 8080);
  assert.equal(service.retries, 0); assert.equal(service.plugins, undefined);
  for (const r of routes) {
    assert.deepEqual(r.protocols, ["https"]); assert.equal(r.strip_path, false);
    assert.equal(r.plugins, undefined); assert.ok(r.paths.every(p => p.startsWith("~/") && p.endsWith("$")));
  }
  const matches = (path, method) => routes.some(r => r.methods.includes(method) && r.paths.some(p => new RegExp("^" + p.slice(1)).test(path)));
  const root = "/api/v1/courses/" + "a".repeat(24) + "/documents/doc-one";
  assert.deepEqual(routes.find(r => r.name === "course-document-delete").methods, ["DELETE", "OPTIONS"]);
  assert.deepEqual(routes.find(r => r.name === "course-document-deletion-status").methods, ["GET", "OPTIONS"]);
  assert.ok(matches(root, "DELETE")); assert.ok(matches(root, "OPTIONS"));
  assert.ok(matches(root + "/deletion", "GET")); assert.ok(matches(root + "/deletion", "OPTIONS"));
  assert.equal(matches(root, "GET"), false); assert.equal(matches(root + "/deletion", "DELETE"), false);
  for (const bad of ["/prefix" + root, root + "/", root + "/deletion/extra", root + "/processing", root + "/reprocess",
    root + "/versions", root.replace("doc-one", "x".repeat(129)), root.replace("doc-one", "bad.pdf"),
    root.replace("a".repeat(24), "invalid"), "/api/v1/courses/" + "a".repeat(24) + "/documents", "/internal/document-versions/cleanup/claim"])
    for (const method of ["GET", "DELETE", "OPTIONS", "POST", "PUT", "PATCH"]) assert.equal(matches(bad, method), false, bad);
  for (const method of ["POST", "PUT", "PATCH", "HEAD"]) {
    assert.equal(matches(root, method), false); assert.equal(matches(root + "/deletion", method), false);
  }
});

test("course document content is one exact HTTPS read route on the Document operations service", () => {
  const kong = YAML.parse(readFileSync("infrastructure/gateway/kong/kong.yml", "utf8"));
  const service = kong.services.find(s => s.name === "document-operations-service");
  const route = service.routes.find(r => r.name === "course-document-content");
  assert.ok(route);
  assert.deepEqual(route.methods, ["GET", "HEAD", "OPTIONS"]);
  assert.deepEqual(route.protocols, ["https"]); assert.equal(route.strip_path, false); assert.equal(route.plugins, undefined);
  const allRoutes = kong.services.flatMap(s => (s.routes ?? []).map(r => ({ ...r, service: s.name })));
  const owners = (path, method) => allRoutes.filter(r => (r.methods ?? [method]).includes(method) && (r.paths ?? []).some(p => p.startsWith("~/")
    ? new RegExp("^" + p.slice(1)).test(path) : path.startsWith(p))).map(r => r.name);
  const root = "/api/v1/courses/" + "a".repeat(24) + "/documents/doc-one";
  for (const method of ["GET", "HEAD", "OPTIONS"]) assert.deepEqual(owners(root + "/content", method), ["course-document-content"]);
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) assert.deepEqual(owners(root + "/content", method), []);
  for (const bad of [root + "/content/", root + "/content/extra", root + "/content.pdf", "/prefix" + root + "/content",
    root.replace("doc-one", "bad.pdf") + "/content", root.replace("a".repeat(24), "invalid") + "/content",
    root.replace("doc-one", "x".repeat(129)) + "/content"])
    assert.equal(owners(bad, "GET").includes("course-document-content"), false, bad);
  const cors = readFileSync("services/document-service/src/main/java/com/linh/document/configuration/DocumentOperationsCors.java", "utf8");
  assert.match(cors, /"\/api\/v1\/courses\/\*\/documents\/\*\*"/);
});
