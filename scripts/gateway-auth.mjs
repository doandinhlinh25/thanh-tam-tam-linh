import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID, randomInt } from "node:crypto";
import { mkdir, writeFile, readFile, chmod } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { BlockList, isIP } from "node:net";
import { resolve, join, isAbsolute } from "node:path";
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

function opensslBinary() {
  const gitOpenSsl = "C:/Program Files/Git/usr/bin/openssl.exe";
  return process.env.OPENSSL_BIN || (process.platform === "win32" && existsSync(gitOpenSsl) ? gitOpenSsl : "openssl");
}

/** Run a unique fixture and remove only resources owned by that exact project. */
export async function runGatewayIntegration() {
  requireDocker();
  const id = randomUUID().replaceAll("-", "").slice(0, 12);
  const project = "duy-tam-gateway-" + id;
  const directory = resolve(root, ".test-data", project);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const networkPrefix = `172.${randomInt(28, 32)}.${randomInt(20, 240)}`;
  const secret = () => randomBytes(32).toString("hex");
  const env = {
    GATEWAY_TEST_ID: id, GATEWAY_TEST_DATA: directory.replaceAll("\\", "/"),
    GATEWAY_TEST_SUBNET: networkPrefix + ".0/24", GATEWAY_TEST_KONG_IP: networkPrefix + ".2",
    GATEWAY_TEST_AUTH_IP: networkPrefix + ".3", GATEWAY_TEST_OPA_IP: networkPrefix + ".4", GATEWAY_TEST_FAULT_IP: networkPrefix + ".5",
    GATEWAY_TEST_TENANT_IP: networkPrefix + ".6",
    GATEWAY_TEST_CONTROL_TOKEN: secret(),
    TENANT_MONGO_USERNAME: "tenant_" + id, TENANT_MONGO_PASSWORD: secret(),
    GATEWAY_TEST_CLIENT_IP: networkPrefix + ".10", GATEWAY_TEST_CLIENT2_IP: networkPrefix + ".11",
    MONGO_USERNAME: "bootstrap_" + id, MONGO_PASSWORD: secret(), MONGO_REPLICA_KEY: secret(),
    AUTH_MONGO_USERNAME: "auth_" + id, AUTH_MONGO_PASSWORD: secret(),
    JWT_SECRET: secret(), AUTH_TENANT_TOKEN: secret(), AUTH_MFA_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    GATEWAY_TEST_PASSWORD: secret(), AUTH_REGISTRATION_ENABLED: "false"
  };
  const envFile = join(directory, ".env");
  await writeFile(envFile, Object.entries(env).map(([key, value]) => [key, value].join("=")).join("\n") + "\n", { mode: 0o600 });
  const cert = spawnSync(opensslBinary(), ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2",
    "-keyout", join(directory, "key.pem"), "-out", join(directory, "cert.pem"),
    "-subj", "/CN=kong", "-addext", "subjectAltName=DNS:kong,DNS:localhost,IP:127.0.0.1"],
  { encoding: "utf8", windowsHide: true, timeout: 30000 });
  if (cert.error || cert.status !== 0) throw new Error("OpenSSL with SAN support is required; no TLS validation bypass is allowed");
  // Host directory remains 0700; individual readonly file mounts are readable by container users.
  await chmod(join(directory, "key.pem"), 0o644);
  await chmod(join(directory, "cert.pem"), 0o644);
  const evidence = { project, result: "RUNNING", phases: [], startedAt: new Date().toISOString() };
  const steps = [];
  const redact = (value) => {
    let safe = value;
    for (const [key, secretValue] of Object.entries(env)) {
      if (/PASSWORD|SECRET|TOKEN|KEY/.test(key)) safe = safe.split(secretValue).join("[REDACTED]");
    }
    return safe.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[JWT]")
      .replace(/(tokenAdmin=)[^;\s]+/g, "$1[REDACTED]");
  };
  const docker = (args, { allowFailure = false, captureOnly = false } = {}) => {
    const run = spawnSync("docker", ["compose", "--project-name", project, "--env-file", envFile, "-f", composeFile, ...args],
      { cwd: root, env: { ...process.env, ...env }, encoding: "utf8", windowsHide: true, timeout: 600000, maxBuffer: 16 * 1024 * 1024 });
    const output = redact((run.stdout || "") + (run.stderr || ""));
    steps.push("Step: " + args.join(" ") + "\n" + output);
    if (!captureOnly && run.stdout) process.stdout.write(redact(run.stdout));
    if (!allowFailure && (run.error || run.status !== 0)) throw new Error("Gateway fixture Docker step failed; inspect sanitized evidence");
    return { status: run.status, output };
  };
  const phase = (name) => {
    console.log("Gateway phase: " + name);
    docker(["run", "--rm", "--no-deps", "runner", "node", "/app/test/gateway-auth.e2e.mjs", name]);
    evidence.phases.push({ name, result: "PASS" });
  };
  try {
    docker(["config", "--quiet"]);
    docker(["build", "auth-service"]);
    docker(["build", "kong"]);
    docker(["run", "--rm", "--no-deps", "opa", "test", "/policies"]);
    docker(["run", "--rm", "--no-deps", "kong", "kong", "config", "parse", "/etc/kong/kong.yml"]);
    docker(["up", "-d", "--no-build", "--wait", "--wait-timeout", "240", "kong"]);
    phase("gate");
    env.AUTH_REGISTRATION_ENABLED = "true";
    docker(["up", "-d", "--no-deps", "--force-recreate", "--wait", "--wait-timeout", "180", "auth-service"]);
    phase("functional");
    phase("rate-client1");
    docker(["run", "--rm", "--no-deps", "client2"]);
    phase("client-ips");
    docker(["stop", "opa"]);
    phase("opa-down");
    docker(["start", "opa"]);
    docker(["up", "-d", "fault"]);
    phase("faults");
    docker(["stop", "mongo"]);
    phase("mongo-down");
    evidence.result = "PASS";
  } catch (error) {
    evidence.result = "FAIL";
    throw error;
  } finally {
    const logs = docker(["logs", "--no-color", "--tail", "500"], { allowFailure: true, captureOnly: true });
    await writeFile(join(directory, "sanitized.log"), logs.output);
    await writeFile(join(directory, "steps.log"), steps.join("\n"));
    const cleanup = docker(["down", "--volumes", "--remove-orphans", "--timeout", "10"], { allowFailure: true, captureOnly: true });
    evidence.cleanup = cleanup.status === 0 ? "PASS" : "FAIL";
    if (cleanup.status !== 0) evidence.result = "FAIL";
    evidence.finishedAt = new Date().toISOString();
    await writeFile(join(directory, "report.json"), JSON.stringify(evidence, null, 2) + "\n");
    if (cleanup.status !== 0) throw new Error("Fixture cleanup failed; only remove resources for project " + project);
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
