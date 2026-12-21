import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { mkdir, writeFile, readFile, chmod, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { BlockList, isIP } from "node:net";
import { resolve, join, dirname, isAbsolute } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const composeFile = resolve(root, "infrastructure/gateway/test/compose.yaml");

/** Validate deployment values without printing configuration or touching a network. */
export function validateGatewayDeployment(env) {
  if ((env.SERVICE_PORT || "8080") !== "8080") throw new Error("Gateway profile requires SERVICE_PORT=8080");
  const peer = env.KONG_INTERNAL_IP;
  const opaPeer = env.OPA_INTERNAL_IP;
  const [network, prefix, ...extra] = (env.GATEWAY_NETWORK_SUBNET || "").split("/");
  if (isIP(peer || "") !== 4 || isIP(opaPeer || "") !== 4 || isIP(network || "") !== 4 || extra.length || !/^([1-9]|[12][0-9])$/.test(prefix || ""))
    throw new Error("Provide a valid gateway subnet and exact IPv4 Kong peer");
  const allowed = new BlockList();
  allowed.addSubnet(network, Number(prefix), "ipv4");
  const addressNumber = (address) => address.split(".").reduce((number, octet) => number * 256 + Number(octet), 0);
  const size = 2 ** (32 - Number(prefix));
  const first = addressNumber(network);
  const last = first + size - 1;
  if (first % size !== 0 || peer === opaPeer || [peer, opaPeer].some((address) =>
    !allowed.check(address, "ipv4") || addressNumber(address) <= first + 1 || addressNumber(address) >= last))
    throw new Error("Kong/OPA require distinct usable peers in a canonical gateway subnet");
  if (env.AUTH_TRUSTED_PROXY_CIDRS !== peer + "/32") throw new Error("Auth must trust only the configured Kong peer /32");
  return true;
}

/** Missing Docker is an explicit failure, never a skipped successful integration run. */
function requireDocker() {
  for (const args of [["version", "--format", "{{.Server.Version}}"], ["compose", "version", "--short"]]) {
    const result = spawnSync("docker", args, { encoding: "utf8", windowsHide: true, timeout: 15000 });
    if (result.error || result.status !== 0) throw new Error("Docker Engine + Compose unavailable; Kong HTTPS integration is BLOCKED");
  }
}

/** Select a private subnet that does not overlap any existing Docker network. */
function availableTestSubnet() {
  const listed = spawnSync("docker", ["network", "ls", "-q"], { encoding: "utf8", timeout: 15000 });
  if (listed.status !== 0) throw new Error("Cannot inspect Docker networks");
  const ids = listed.stdout.trim().split(/\s+/).filter(Boolean);
  const inspected = ids.length ? spawnSync("docker", ["network", "inspect", ...ids], {
    encoding: "utf8", timeout: 15000, maxBuffer: 8 * 1024 * 1024
  }) : null;
  if (inspected && inspected.status !== 0) throw new Error("Cannot inspect Docker network subnets");
  const number = (address) => address.split(".").reduce((total, octet) => total * 256 + Number(octet), 0);
  const ranges = (inspected ? JSON.parse(inspected.stdout) : []).flatMap((network) =>
    (network.IPAM?.Config || []).map((entry) => entry.Subnet).filter((cidr) => cidr && !cidr.includes(":")))
    .map((cidr) => {
      const [address, prefix] = cidr.split("/");
      const size = 2 ** (32 - Number(prefix));
      return [Math.floor(number(address) / size) * size, size];
    });
  const candidates = Array.from({ length: 1024 }, (_, index) =>
    `10.${240 + Math.floor(index / 256)}.${index % 256}.0`);
  const selected = candidates.find((address) => ranges.every(([start, size]) =>
    number(address) + 256 <= start || number(address) >= start + size));
  if (!selected) throw new Error("No free gateway test subnet");
  return selected.slice(0, -2);
}

function opensslBinary() {
  const gitOpenSsl = "C:/Program Files/Git/usr/bin/openssl.exe";
  return process.env.OPENSSL_BIN || (process.platform === "win32" && existsSync(gitOpenSsl) ? gitOpenSsl : "openssl");
}

/** Create fixture secrets and TLS material, removing the generated directory on setup failure. */
export async function prepareGatewayFixture(directory, env, binary = opensslBinary()) {
  let directoryCreated = false;
  try {
    await mkdir(dirname(directory), { recursive: true });
    await mkdir(directory, { mode: 0o700 });
    directoryCreated = true;
    await writeFile(join(directory, ".env"), Object.entries(env).map(([key, value]) => [key, value].join("=")).join("\n") + "\n", { mode: 0o600 });
    const cert = spawnSync(binary, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2",
      "-keyout", join(directory, "key.pem"), "-out", join(directory, "cert.pem"),
      "-subj", "/CN=kong", "-addext", "subjectAltName=DNS:kong,DNS:localhost,IP:127.0.0.1"],
    { encoding: "utf8", windowsHide: true, timeout: 30000 });
    if (cert.error || cert.status !== 0) throw new Error();
    // Host directory remains 0700; individual readonly file mounts are readable by container users.
    await chmod(join(directory, "key.pem"), 0o644);
    await chmod(join(directory, "cert.pem"), 0o644);
  } catch {
    if (directoryCreated) {
      try {
        await rm(directory, { recursive: true, force: true });
      } catch {
        throw new Error("Gateway fixture setup failed and generated-file cleanup also failed");
      }
    }
    throw new Error(directoryCreated ? "Gateway fixture setup failed; generated files were removed" : "Gateway fixture directory could not be created");
  }
}

/** Run a unique fixture and remove only resources owned by that exact project. */
export async function runGatewayIntegration() {
  const d03 = process.env.GATEWAY_D03_E2E === "1";
  const abortAfter = process.env.GATEWAY_TEST_ABORT_AFTER_PHASE;
  if (abortAfter && abortAfter !== "tenant-functional") throw new Error("Unknown fixture abort phase");
  requireDocker();
  const id = randomUUID().replaceAll("-", "").slice(0, 12);
  const project = "duy-tam-gateway-" + id;
  const directory = resolve(root, ".test-data", project);
  const networkPrefix = availableTestSubnet();
  const secret = () => randomBytes(32).toString("hex");
  const gatewayTenantToken = secret();
  const env = {
    GATEWAY_TEST_ID: id, GATEWAY_TEST_DATA: directory.replaceAll("\\", "/"),
    GATEWAY_TEST_SUBNET: networkPrefix + ".0/24", GATEWAY_TEST_KONG_IP: networkPrefix + ".2",
    GATEWAY_TEST_AUTH_IP: networkPrefix + ".3", GATEWAY_TEST_OPA_IP: networkPrefix + ".4", GATEWAY_TEST_FAULT_IP: networkPrefix + ".5",
    GATEWAY_TEST_TENANT_IP: networkPrefix + ".6",
    GATEWAY_TEST_PROBE_IP: networkPrefix + ".7",
    GATEWAY_TEST_CHAT_PROBE_IP: networkPrefix + ".8",
    GATEWAY_TEST_CONTROL_TOKEN: secret(),
    TENANT_MONGO_USERNAME: "tenant_" + id, TENANT_MONGO_PASSWORD: secret(),
    GATEWAY_TEST_CLIENT_IP: networkPrefix + ".10", GATEWAY_TEST_CLIENT2_IP: networkPrefix + ".11",
    MONGO_USERNAME: "bootstrap_" + id, MONGO_PASSWORD: secret(), MONGO_REPLICA_KEY: secret(),
    AUTH_MONGO_USERNAME: "auth_" + id, AUTH_MONGO_PASSWORD: secret(),
    JWT_SECRET: secret(), AUTH_TENANT_TOKEN: secret(), AUTH_MFA_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    GATEWAY_TENANT_TOKEN: gatewayTenantToken,
    DOCUMENT_SERVICE_TOKEN: secret(), DOCUMENT_MONGO_USERNAME: "document_" + id,
    DOCUMENT_MONGO_PASSWORD: secret(), REDIS_PASSWORD: secret(),
    S3_ACCESS_KEY: "gateway" + id, S3_SECRET_KEY: secret(),
    D03_PRODUCER_PASSWORD: secret(), D03_WORKER_PASSWORD: secret(), D03_OPERATOR_PASSWORD: secret(),
    GATEWAY_UPLOAD_CONFIG: Buffer.from(JSON.stringify({ token: gatewayTenantToken, origins: ["https://kong:8443"] })).toString("base64"),
    GATEWAY_TEST_PASSWORD: secret(), AUTH_REGISTRATION_ENABLED: "false"
  };
  const envFile = join(directory, ".env");
  await prepareGatewayFixture(directory, env);
  if (d03) {
    const hash = (value) => createHash("sha256").update(value).digest("hex");
    const acl = [
      "user default off",
      `user producer on #${hash(env.D03_PRODUCER_PASSWORD)} +ping +hello +client|setinfo +eval +evalsha +script|load +exists +xadd +set +waitaof ~document-ingestion:published:* ~document-ingestion`,
      `user worker on #${hash(env.D03_WORKER_PASSWORD)} +ping +hello +client|setinfo +xgroup|create +xreadgroup +xack +xpending +xclaim +xautoclaim +xrange ~document-ingestion`,
      `user operator on #${hash(env.D03_OPERATOR_PASSWORD)} +ping +hello +client|setinfo +xlen +xrange +xpending +xinfo +get ~document-ingestion* `
    ].join("\n");
    await writeFile(join(directory, "users.acl"), acl + "\n", { mode: 0o600 });
  }
  const git = (args) => spawnSync("git", args, { cwd: root, encoding: "utf8" }).stdout?.trim();
  const evidence = { project, commit: git(["rev-parse", "HEAD"]), dirty: Boolean(git(["status", "--porcelain"])),
    result: "RUNNING", phases: [], startedAt: new Date().toISOString() };
  const steps = [];
  const redact = (value) => {
    let safe = value;
    for (const [key, secretValue] of Object.entries(env)) {
      if (/PASSWORD|SECRET|TOKEN|KEY|UPLOAD_CONFIG/.test(key)) safe = safe.split(secretValue).join("[REDACTED]");
    }
    return safe.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[JWT]")
      .replace(/(tokenAdmin=)[^;\s]+/g, "$1[REDACTED]");
  };
  const docker = (args, { allowFailure = false, captureOnly = false } = {}) => {
    const run = spawnSync("docker", ["compose", "--profile", "test", "--project-name", project, "--env-file", envFile, "-f", composeFile,
      ...(d03 ? ["-f", resolve(root, "infrastructure/gateway/test/d03.compose.yaml")] : []), ...args],
      { cwd: root, env: { ...process.env, ...env }, encoding: "utf8", windowsHide: true, timeout: args[0] === "build" ? 600000 : 180000, maxBuffer: 16 * 1024 * 1024 });
    const output = redact((run.stdout || "") + (run.stderr || ""));
    steps.push("Step: " + args.join(" ") + "\n" + output);
    if (!captureOnly && args[0] !== "build" && run.stdout) process.stdout.write(redact(run.stdout));
    if (!allowFailure && (run.error || run.status !== 0)) throw new Error("Gateway fixture Docker step failed; inspect sanitized evidence");
    return { status: run.status, output };
  };
  const phase = (name, file = "gateway-auth.e2e.mjs") => {
    const started = Date.now();
    console.log("Gateway phase: " + name);
    try {
      docker(["run", "--rm", "--no-deps", "runner", "node", "/app/test/" + file, name]);
      evidence.phases.push({ name, result: "PASS", durationMs: Date.now() - started });
    } catch (error) {
      evidence.phases.push({ name, result: "FAIL", durationMs: Date.now() - started });
      throw error;
    }
    if (abortAfter === name) {
      evidence.controlledFailureAfter = name;
      evidence.phases.push({ name: "controlled-failure", result: "INJECTED_FAILURE" });
      throw new Error("Controlled fixture failure after " + name);
    }
  };
  const tenantPhase = (name) => phase(name, "gateway-tenant-course.e2e.mjs");
  const restartTenant = () => docker(["up", "-d", "--no-build", "--no-deps", "--force-recreate", "--wait", "--wait-timeout", "90", "tenant-service"]);
  const mongoFault = (value, options) => docker(["exec", "-T", "-e", "GATEWAY_TEST_MONGO_FAULT=" + value,
    "mongo", "mongosh", "--quiet", "--nodb", "--file", "/bootstrap/mongo-fault.js"], options);
  try {
    docker(["config", "--quiet"]);
    docker(["build", "auth-service"]);
    docker(["build", "kong"]);
    docker(["build", "document-service"]);
    docker(["build", "s3"]);
    docker(["build", "s3-init"]);
    if (d03) docker(["build", "d03-e2e"]);
    evidence.images = ["gateway-auth-node", "gateway-auth-kong", "gateway-auth-document", "gateway-auth-s3", "gateway-auth-mc"].map((prefix) => {
      const name = prefix + ":" + id;
      const result = spawnSync("docker", ["image", "inspect", "--format", "{{.Id}}", name], { encoding: "utf8", timeout: 15000 });
      if (result.status !== 0) throw new Error("Fixture image inspection failed");
      return { name, id: result.stdout.trim() };
    });
    docker(["run", "--rm", "--no-deps", "opa", "test", "/policies"]);
    docker(["run", "--rm", "--no-deps", "kong", "kong", "config", "parse", "/etc/kong/kong.yml"]);
    docker(["up", "-d", "--no-build", "--wait", "--wait-timeout", "45", "chat-route-probe"]);
    docker(["up", "-d", "--no-build", "--wait", "--wait-timeout", "240", "kong"]);
    phase("gate");
    env.AUTH_REGISTRATION_ENABLED = "true";
    docker(["up", "-d", "--no-deps", "--force-recreate", "--wait", "--wait-timeout", "180", "auth-service"]);
    phase("functional");
    phase("rate-client1");
    docker(["run", "--rm", "--no-deps", "client2"]);
    phase("client-ips");
    tenantPhase("tenant-functional");
    // Transport-only probe through the production Kong configuration, not a Chat authorization mock.
    try { phase("chat-routing", "gateway-chat.e2e.mjs"); }
    finally { docker(["stop", "chat-route-probe"]); }
    docker(["up", "-d", "--no-build", "redis", "s3"]);
    docker(["run", "--rm", "--no-deps", "s3-init"]);
    docker(["up", "-d", "--no-build", "document-service"]);
    if (d03) {
      docker(["up", "-d", "--no-build", "--wait", "--wait-timeout", "180", "document-service"]);
      const started = Date.now();
      docker(["run", "--rm", "--no-deps", "d03-e2e"]);
      evidence.phases.push({ name: "d03-real-gateway-upload-extraction", result: "PASS", durationMs: Date.now() - started });
      docker(["up", "-d", "--no-build", "fault"]);
      tenantPhase("upload-faults");
      docker(["run", "--rm", "--no-deps", "client2", "node", "/app/test/gateway-auth.e2e.mjs", "upload-direct"]);
      docker(["stop", "tenant-service"]);
      try { tenantPhase("upload-dependency-failure"); } finally { restartTenant(); }
      docker(["stop", "opa"]);
      try { tenantPhase("upload-dependency-failure"); } finally { docker(["start", "opa"]); }
    }
    if (!d03) {
    tenantPhase("upload-authorization");
    docker(["run", "--rm", "--no-deps", "client2", "node", "/app/test/gateway-auth.e2e.mjs", "upload-direct"]);
    tenantPhase("tenant-http");
    docker(["up", "-d", "--no-build", "tenant-auth-probe"]);
    tenantPhase("tenant-save-session");
    docker(["stop", "auth-service"]);
    try { tenantPhase("tenant-auth-down"); }
    finally { docker(["up", "-d", "--no-build", "--no-deps", "--wait", "--wait-timeout", "90", "auth-service"]); }
    tenantPhase("tenant-recovery");
    docker(["stop", "tenant-service"]);
    try { tenantPhase("tenant-upstream-down"); tenantPhase("upload-dependency-failure"); }
    finally { restartTenant(); }
    tenantPhase("tenant-recovery");
    env.GATEWAY_TEST_TENANT_AUTH_URL = "http://tenant-auth-probe:8080";
    restartTenant();
    try { tenantPhase("tenant-races"); tenantPhase("tenant-auth-faults"); }
    finally { delete env.GATEWAY_TEST_TENANT_AUTH_URL; restartTenant(); }
    mongoFault("on");
    try { tenantPhase("tenant-db-faults"); }
    finally { mongoFault("off"); }
    tenantPhase("tenant-recovery");
    docker(["stop", "opa"]);
    try { phase("opa-down"); tenantPhase("tenant-opa-down"); tenantPhase("upload-dependency-failure"); }
    finally { docker(["start", "opa"]); }
    docker(["up", "-d", "--no-build", "fault"]);
    tenantPhase("upload-faults");
    phase("faults");
    tenantPhase("tenant-upstream-faults");
    tenantPhase("tenant-recovery");
    docker(["stop", "mongo"]);
    phase("mongo-down");
    }
    evidence.result = "PASS";
  } catch (error) {
    evidence.result = "FAIL";
    throw error;
  } finally {
    // Cleanup is attempted before any evidence write, including a failed log capture.
    mongoFault("off", { allowFailure: true, captureOnly: true });
    const logs = docker(["logs", "--no-color", "--tail", "500"], { allowFailure: true, captureOnly: true });
    const cleanup = docker(["down", "--volumes", "--remove-orphans", "--timeout", "10"], { allowFailure: true, captureOnly: true });
    evidence.cleanup = cleanup.status === 0 ? "PASS" : "FAIL";
    if (cleanup.status !== 0) evidence.result = "FAIL";
    const owned = (kind) => spawnSync("docker", kind === "container" ? ["ps", "-aq", "--filter", "label=com.docker.compose.project=" + project]
      : [kind, "ls", "-q", "--filter", "label=com.docker.compose.project=" + project], { encoding: "utf8", timeout: 15000 });
    const resources = ["container", "network", "volume"].map(owned);
    if (resources.some((result) => result.error || result.status !== 0 || result.stdout.trim())) {
      evidence.cleanup = "FAIL"; evidence.result = "FAIL";
    }
    evidence.imageCleanup = [];
    for (const prefix of ["gateway-auth-node", "gateway-auth-kong", "gateway-auth-document", "gateway-auth-s3", "gateway-auth-mc", ...(d03 ? ["gateway-auth-d03"] : [])]) {
      const name = prefix + ":" + id;
      const inspected = spawnSync("docker", ["image", "inspect", "--format", "{{.Id}}", name], { encoding: "utf8", timeout: 15000 });
      if (inspected.status !== 0) continue;
      const users = spawnSync("docker", ["ps", "-aq", "--filter", "ancestor=" + inspected.stdout.trim()], { encoding: "utf8", timeout: 15000 });
      const removed = users.status === 0 && !users.stdout.trim()
        ? spawnSync("docker", ["image", "rm", name], { encoding: "utf8", timeout: 30000 }) : null;
      const result = removed?.status === 0 ? "PASS" : "BLOCKED";
      evidence.imageCleanup.push({ name, result });
      if (result !== "PASS") { evidence.cleanup = "FAIL"; evidence.result = "FAIL"; }
    }
    const captured = redact(steps.join("\n"));
    evidence.secretScan = Object.entries(env).filter(([key]) => /PASSWORD|SECRET|TOKEN|KEY|UPLOAD_CONFIG/.test(key))
      .every(([, value]) => !captured.includes(value) && !logs.output.includes(value)) ? "PASS" : "FAIL";
    if (evidence.secretScan !== "PASS") evidence.result = "FAIL";
    if (evidence.cleanup === "PASS") {
      try {
        await Promise.all([".env", "key.pem", "cert.pem", ...(d03 ? ["users.acl"] : [])].map((name) => rm(join(directory, name), { force: true })));
        evidence.credentialCleanup = "PASS";
      } catch {
        evidence.credentialCleanup = "FAIL"; evidence.result = "FAIL";
      }
    } else evidence.credentialCleanup = "BLOCKED";
    evidence.finishedAt = new Date().toISOString();
    await writeFile(join(directory, "sanitized.log"), logs.output);
    await writeFile(join(directory, "steps.log"), captured);
    await writeFile(join(directory, "report.json"), JSON.stringify(evidence, null, 2) + "\n");
    if (evidence.cleanup !== "PASS" || evidence.secretScan !== "PASS" || evidence.credentialCleanup !== "PASS")
      throw new Error("Fixture cleanup/evidence check failed for project " + project);
  }
  console.log("PASS: Kong HTTPS integration; evidence " + join(directory, "report.json"));
}

async function main() {
  const command = process.argv[2];
  if (command === "check") {
    const fileEnv = {};
    const args = process.argv.slice(3);
    for (let index = 0; index < args.length; index += 1) {
      if (args[index] === "--deployment") continue;
      if (args[index] !== "--env-file" || !args[index + 1] || args[index + 1].startsWith("--"))
        throw new Error("check accepts --deployment and repeatable --env-file paths");
      const dotenv = createRequire(resolve(root, "services/auth-service/package.json"))("dotenv");
      Object.assign(fileEnv, dotenv.parse(await readFile(resolve(root, args[index + 1]))));
      index += 1;
    }
    const deployment = { ...fileEnv, ...process.env };
    if (process.argv.includes("--deployment")) {
      validateGatewayDeployment(deployment);
      if (!deployment.KONG_TLS_DIR || !isAbsolute(deployment.KONG_TLS_DIR) || !existsSync(resolve(deployment.KONG_TLS_DIR, "cert.pem")) || !existsSync(resolve(deployment.KONG_TLS_DIR, "key.pem")))
        throw new Error("Absolute KONG_TLS_DIR must contain cert.pem and key.pem outside Git");
    }
    if ((deployment.SERVICE_PORT || "8080") !== "8080") throw new Error("Gateway profile requires SERVICE_PORT=8080");
    requireDocker();
    console.log("Docker + Compose available. Run npm run test:gateway-auth for real integration evidence.");
  } else if (command === "test") await runGatewayIntegration();
  else throw new Error("Usage: node scripts/gateway-auth.mjs check [--deployment] [--env-file path] | test");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
