const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const YAML = require("yaml");

const source = readFileSync("infrastructure/local-full/compose.yaml", "utf8");
const compose = YAML.parse(source, { merge: true });
const load = () => import("../infrastructure/local-full/local-full.mjs");

test("local-full init supplies every variable the compose file needs", async () => {
  const { createEnv } = await load();
  const env = createEnv({ data: "/tmp/local-full", ai: true });
  // `$$` is a literal dollar for the container, not an interpolation.
  const used = [...source.replace(/\$\$/g, "").matchAll(/\$\{([A-Z0-9_]+)([^}]*)\}/g)];
  const missing = used.filter(([, name, rest]) => !(name in env) && !rest.startsWith(":-")).map(([, name]) => name);
  assert.deepEqual(missing, []);
});

test("local-full generates distinct secrets and a matching upload config", async () => {
  const { createEnv } = await load();
  const env = createEnv({ data: "/tmp/local-full", webPort: 8090 });
  const secret = /(PASS|PASSWORD|SECRET|TOKEN|KEY)$/;
  // The S3 access key is an identifier, not a secret.
  const values = Object.entries(env).filter(([name, value]) => secret.test(name) && name !== "S3_ACCESS_KEY" && value && value !== "not-configured").map(([, value]) => value);
  assert.ok(values.length > 20);
  assert.equal(new Set(values).size, values.length);
  assert.ok(values.every((value) => value.length >= 32));
  assert.notEqual(createEnv({ data: "/tmp/local-full" }).JWT_SECRET, env.JWT_SECRET);
  const upload = JSON.parse(Buffer.from(env.GATEWAY_UPLOAD_CONFIG, "base64"));
  assert.equal(upload.token, env.GATEWAY_TENANT_TOKEN);
  assert.ok(upload.origins.includes("http://localhost:8090"));
});

test("local-full starts without a model key: chat reports ready only with all four values", async () => {
  const { createEnv } = await load();
  const env = createEnv({ data: "/tmp/local-full" });
  for (const name of ["BASE_URL", "MODEL", "API_KEY", "API_ACCESS_TOKEN"]) assert.ok(env[`CHAT_LLM_${name}`], name);
  assert.match(env.CHAT_LLM_BASE_URL, /\.invalid\//);
});

test("local-full commits no secret values and publishes only the web port on loopback", () => {
  const secret = /(PASS|PASSWORD|SECRET|SECRET_KEY|ACCESS_KEY|ACCESS_KEY_ID|REPLICA_KEY|ENCRYPTION_KEY|TOKEN|API_KEY|KEY_RING|URI)$/;
  for (const [service, definition] of Object.entries(compose.services)) {
    for (const [name, value] of Object.entries(definition.environment ?? {})) {
      if (secret.test(name)) assert.match(String(value), /\$\{/, `${service}.${name} must come from .env`);
    }
    if (service === "web") assert.deepEqual(definition.ports, ["127.0.0.1:${WEB_PORT:-8080}:80"]);
    else assert.equal(definition.ports, undefined, `${service} must not publish ports`);
  }
});

test("local-full keeps Kong and OPA addresses out of the automatic range", async () => {
  const { createEnv } = await load();
  const env = createEnv({ data: "/tmp/local-full", subnet: "10.99.5" });
  assert.equal(compose.networks.gateway.ipam.config[0].ip_range, "${GATEWAY_IP_RANGE}");
  assert.equal(env.GATEWAY_IP_RANGE, "10.99.5.128/25");
  for (const address of [env.KONG_IP, env.OPA_IP]) assert.ok(Number(address.split(".")[3]) < 128, address);
});

test("local-full refuses to make new passwords over old data", async () => {
  const { assertNoOldData } = await load();
  assert.throws(() => assertNoOldData(["x", "eduassist-local_mongo-data"]), /eduassist-local_mongo-data/);
  assert.doesNotThrow(() => assertNoOldData(["minhtam_mongo-data", ""]));
});

test("local-full ignores shell variables that would override the generated file", async () => {
  const { composeEnvironment } = await load();
  const child = composeEnvironment(source, { JWT_SECRET: "from-shell", SMTP_URL: "from-shell", PATH: "/bin", DOCKER_HOST: "unix:///x" });
  assert.deepEqual(child, { PATH: "/bin", DOCKER_HOST: "unix:///x" });
  // The data folder is wherever it is now, not where .env says it was created.
  assert.equal(composeEnvironment(source, {}, "/new/place").LOCAL_FULL_DATA, "/new/place");
});

test("local-full builds every locally built service it starts", async () => {
  const { buildOrder } = await load();
  const built = Object.entries(compose.services).filter(([, definition]) => definition.build).map(([name]) => name);
  assert.deepEqual([...buildOrder(true)].sort(), built.sort());
});
