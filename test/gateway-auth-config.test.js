const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const YAML = require("yaml");
const { spawnSync, execFileSync } = require("node:child_process");
const { resolve } = require("node:path");
const read = (path) => readFileSync(path, "utf8");
const kong = YAML.parse(read("infrastructure/gateway/kong/kong.yml"));

test("normal fixture responses require valid JSON even on error statuses", async () => {
  const { decodeGatewayTestResponse: decode } = await import("./gateway-auth-response.mjs");
  assert.deepEqual(decode('{"csrfToken":"fixture"}', 200), { body: { csrfToken: "fixture" }, bodyFormat: "json" });
  assert.deepEqual(decode("", 204), { body: null, bodyFormat: "empty" });
  for (const status of [200, 401, 403, 429, 502, 503, 504])
    assert.throws(() => decode("<html>upstream error</html>", status), /Expected JSON/);
});

test("fault requests accept non-JSON only for their declared upstream status", async () => {
  const { decodeGatewayTestResponse: decode } = await import("./gateway-auth-response.mjs");
  for (const status of [502, 503, 504]) {
    const options = { nonJsonStatuses: [status] };
    assert.deepEqual(decode("upstream failed", status, options), { body: null, bodyFormat: "non-json" });
    assert.deepEqual(decode('{"message":"failed"}', status, options).body, { message: "failed" });
    for (const unexpected of [200, 401, 403, 429, ...[502, 503, 504].filter((code) => code !== status)])
      assert.throws(() => decode("not-json", unexpected, options), /Expected JSON/);
  }
  assert.throws(() => decode("not-json", 200, { nonJsonStatuses: [200] }), /Only expected upstream/);
});

test("raw and JSON fault responses remain bounded without returning error-body contents", async () => {
  const { decodeGatewayTestResponse: decode, MAX_GATEWAY_TEST_RESPONSE_BYTES: limit } = await import("./gateway-auth-response.mjs");
  assert.equal(decode("x".repeat(limit), 502, { nonJsonStatuses: [502] }).body, null);
  for (const body of ["x".repeat(limit + 1), "é".repeat(limit / 2 + 1), JSON.stringify("x".repeat(limit))])
    assert.throws(() => decode(body, 502, { nonJsonStatuses: [502] }), /size limit/);
});

test("Auth and gateway workflows propagate failed tests through tee", () => {
  for (const file of ["gateway-auth", "auth-features"]) {
    const workflow = YAML.parse(read(`.github/workflows/${file}.yml`));
    assert.equal(workflow.defaults.run.shell, "bash");
    for (const job of Object.values(workflow.jobs)) {
      for (const step of job.steps.filter((step) => step.run?.includes("| tee"))) {
        assert.equal(step.shell || job.defaults?.run?.shell || workflow.defaults.run.shell, "bash");
      }
    }
  }
  const bash = process.platform === "win32"
    ? resolve(execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim(), "../../../bin/bash.exe") : "bash";
  // These are the exact flags Actions applies for an explicit bash shell.
  const failed = spawnSync(bash, ["--noprofile", "--norc", "-e", "-o", "pipefail", "-c", "false | tee /dev/null"]);
  assert.ifError(failed.error);
  assert.equal(failed.status, 1);
});

test("gateway Auth exposes exact HTTPS methods/paths and never admin/internal endpoints", () => {
  for (const service of kong.services) for (const route of service.routes) for (const path of route.paths || []) {
    assert.ok(path.startsWith("/") || path.startsWith("~/"), "Kong schema rejects route path: " + path);
  }
  const service = kong.services.find((item) => item.name === "auth-service");
  assert.equal(service.host, "auth-service");
  assert.equal(service.port, 8080);
  assert.equal(service.retries, 0);
  assert.equal(service.connect_timeout, 3000);
  assert.equal(service.read_timeout, 10000);
  assert.equal(service.write_timeout, 10000);
  assert.equal(service.plugins, undefined);
  const accepts = (path, method) => service.routes.some((route) =>
    route.methods.includes(method) && route.paths.some((pattern) => new RegExp("^" + pattern.slice(1)).test(path)));
  for (const name of ["register", "login", "login/2fa", "logout", "password/forgot", "password/reset"]) {
    assert.ok(accepts("/api/v1/auth/" + name, "POST"));
    assert.ok(accepts("/api/v1/auth/" + name, "OPTIONS"));
    assert.equal(accepts("/api/v1/auth/" + name, "GET"), false);
  }
  for (const name of ["me", "csrf"]) for (const method of ["GET", "HEAD", "OPTIONS"])
    assert.ok(accepts("/api/v1/auth/" + name, method));
  for (const path of ["/internal/auth/introspect", "/admin/account/login", "/admin/account-admin/create", "/api/v1/auth/logout-all", "/api/v1/auth/change-password", "/api/v1/auth/password", "/api/v1/auth/password/", "/api/v1/auth/password/change", "/api/v1/auth/password/forgot/extra", "/api/v1/auth/password/reset/", "/api/v1/auth/password/forgotten", "/api/v1/auth/password/reset%2Fx", "/API/V1/AUTH/password/forgot", "/api/v1/auth//password/forgot", "/api/v1/auth/password/forgot ", "/api/v1/auth/password/forgot;x", "/admin/account/password/forgot", "/api/v1/auth/login/extra", "/api/v1/auth/login/", "/api/v1/authx/login", "/health/ready", "/prefix/api/v1/auth/login", "/api/v1/auth/login/suffix"])
    for (const method of ["POST", "GET", "OPTIONS"]) assert.equal(accepts(path, method), false);
  for (const route of service.routes) {
    assert.equal(route.strip_path, false);
    assert.equal(route.path_handling, "v0");
    assert.deepEqual(route.protocols, ["https"]);
    assert.equal(route.plugins, undefined);
  }
});

test("auth contract public mutations match exactly the Kong auth routes", () => {
  const contract = YAML.parse(read("contracts/openapi/auth-account.v1.yaml"));
  const service = kong.services.find((item) => item.name === "auth-service");
  const posted = (path) => service.routes.some((route) =>
    route.methods.includes("POST") && route.paths.some((pattern) => new RegExp("^" + pattern.slice(1)).test("/api/v1/auth/" + path)));
  const exposed = contract["x-gateway-exposure"].mutationPaths;
  assert.ok(exposed.includes("password/forgot") && exposed.includes("password/reset"));
  for (const path of exposed) {
    assert.ok(posted(path), "Kong must route " + path);
    assert.ok(contract.paths["/" + path]?.post, "Contract must define " + path);
  }
  assert.equal(contract.paths["/password/forgot"].post.operationId, "forgotPassword");
  assert.equal(contract.paths["/password/reset"].post.operationId, "resetPassword");
  for (const path of ["/password/forgot", "/password/reset"]) {
    assert.deepEqual(contract.paths[path].post.security, []);
    assert.equal(contract.paths[path].post.parameters[0].name, "Origin");
  }
  // Every other Auth account route stays a direct-service API: derive them from the real router.
  const exposedRoutes = new Set(["POST register", "POST login", "POST login/2fa", "POST logout", "POST password/forgot", "POST password/reset", "GET me", "GET csrf"]);
  const source = read("services/auth-service/routes/admin/account.route.ts");
  const routes = [...source.matchAll(/router\.(get|post|patch|delete)\(\s*"\/([^"]*)"/g)].map((m) => [m[1].toUpperCase(), m[2].replace(/:[A-Za-z]+/g, "x")]);
  assert.ok(routes.length >= 18, "router parsing must find the account routes");
  for (const [method, path] of routes) {
    const accepted = service.routes.some((route) => route.methods.includes(method) &&
      route.paths.some((pattern) => new RegExp("^" + pattern.slice(1)).test("/api/v1/auth/" + path)));
    assert.equal(accepted, exposedRoutes.has(method + " " + path), method + " " + path);
  }
  for (const key of exposedRoutes) assert.ok(routes.some(([method, path]) => key === method + " " + path), "Router must still define " + key);
});

test("gateway retains fail-closed business OPA without placing it on session APIs", () => {
  for (const name of ["tenant-service", "billing-service", "notification-service"]) {
    const service = kong.services.find((item) => item.name === name);
    assert.ok(service.plugins.some((plugin) => plugin.name === "opa-authorizer"));
  }
  assert.match(read("infrastructure/gateway/opa/policies/authz.rego"), /"allow": false/);
  assert.match(read("infrastructure/gateway/kong/plugins/opa-authorizer/schema.lua"), /fail_open[\s\S]*?default = false/);
});

test("course upload is scoped to the document upstream and protected by OPA", () => {
  const service = kong.services.find((item) => item.name === "document-operations-service");
  const route = service.routes.find((item) => item.name === "course-document-upload");
  assert.equal(service.host, "document-service");
  assert.deepEqual(route.methods, ["POST", "OPTIONS"]);
  assert.deepEqual(route.protocols, ["https"]);
  assert.equal(route.strip_path, false);
  assert.ok(route.plugins.some((plugin) => plugin.name === "opa-authorizer"));
  const matches = (path) => new RegExp(route.paths[0].slice(1)).test(path);
  assert.ok(matches("/api/v1/courses/0123456789abcdef01234567/documents"));
  for (const path of ["/api/v1/courses/invalid/documents", "/api/v1/courses/0123456789abcdef01234567/documents/extra"])
    assert.equal(matches(path), false);
});

test("OPA dependency failures cannot bypass authorization through fail_open", () => {
  const handler = read("infrastructure/gateway/kong/plugins/opa-authorizer/handler.lua");
  assert.doesNotMatch(handler, /config\.fail_open/);
  assert.match(handler, /return exit_with_error\(config\.unavailable_status/);
});

test("gateway production topology keeps admin local, TLS explicit and proxy IP exact", () => {
  const compose = YAML.parse(read("infrastructure/gateway/compose.yaml"));
  const node = YAML.parse(read("infrastructure/node/compose.yaml"));
  const service = compose.services.kong;
  assert.equal(service.environment.KONG_ROUTER_FLAVOR, "traditional_compatible");
  assert.equal(service.environment.KONG_TRUSTED_IPS, "");
  assert.ok(service.volumes.some((item) => item.endsWith(":/etc/kong/tls:ro")));
  assert.ok(service.ports.some((item) => item.startsWith("127.0.0.1:") && item.endsWith(":8001")));
  assert.equal(service.networks["saas-gateway"].ipv4_address, "${KONG_INTERNAL_IP:?Set the exact trusted Kong IP}");
  assert.ok(node.services["auth-service"].environment.AUTH_TRUSTED_PROXY_CIDRS);
  assert.equal(node.services["auth-service"].ports, undefined);
});

test("gateway deployment preflight rejects mismatched ports, broad trust and out-of-network peers", async () => {
  const { validateGatewayDeployment } = await import("../scripts/gateway-auth.mjs");
  const env = { SERVICE_PORT: "8080", GATEWAY_NETWORK_SUBNET: "172.29.90.0/24", KONG_INTERNAL_IP: "172.29.90.2", OPA_INTERNAL_IP: "172.29.90.3", AUTH_TRUSTED_PROXY_CIDRS: "172.29.90.2/32" };
  assert.equal(validateGatewayDeployment(env), true);
  for (const override of [{ SERVICE_PORT: "4001" }, { AUTH_TRUSTED_PROXY_CIDRS: "172.29.90.0/24" }, { KONG_INTERNAL_IP: "172.29.91.2" }, { GATEWAY_NETWORK_SUBNET: "0.0.0.0/0" }, { KONG_INTERNAL_IP: "invalid" }, { OPA_INTERNAL_IP: "172.29.90.2" }, { OPA_INTERNAL_IP: "172.29.90.255" }, { OPA_INTERNAL_IP: "172.29.90.1" }])
    assert.throws(() => validateGatewayDeployment({ ...env, ...override }));
});

test("gateway HTTPS fixture uses real production routes, private replica set and separate clients", () => {
  const fixture = YAML.parse(read("infrastructure/gateway/test/compose.yaml"));
  assert.equal(fixture.services.kong.environment.KONG_ROUTER_FLAVOR, "traditional_compatible");
  for (const service of Object.values(fixture.services)) assert.equal(service.ports, undefined);
  assert.equal(fixture.services["auth-service"].environment.NODE_ENV, "production");
  assert.equal(fixture.services["auth-service"].environment.AUTH_REGISTRATION_ENABLED, "${AUTH_REGISTRATION_ENABLED:-false}");
  assert.ok(fixture.services.kong.volumes.includes("../kong/kong.yml:/etc/kong/kong.yml:ro"));
  assert.ok(fixture.networks.database.internal);
  assert.notEqual(fixture.services.runner.networks.edge.ipv4_address, fixture.services.client2.networks.edge.ipv4_address);
  assert.equal(fixture.services.kong.environment.KONG_TRUSTED_IPS, "");
  const images = Object.fromEntries(read("infrastructure/gateway/.env.example").split(/\r?\n/).filter((line) => line.includes("=")).map((line) => {
    const index = line.indexOf("=");
    return [line.slice(0, index), line.slice(index + 1)];
  }));
  assert.equal(fixture.services.kong.build.args.KONG_BASE_IMAGE, images.KONG_IMAGE);
  assert.equal(fixture.services.opa.image, images.OPA_IMAGE);
  assert.ok(images.KONG_IMAGE.includes("@sha256:"));
  assert.ok(images.OPA_IMAGE.includes("@sha256:"));
  assert.equal(read("test/gateway-auth.e2e.mjs").includes("rejectUnauthorized: false"), false);
});
