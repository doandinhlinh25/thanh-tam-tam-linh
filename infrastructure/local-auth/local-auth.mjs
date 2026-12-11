import { spawn } from "node:child_process";
import { randomBytes, randomInt } from "node:crypto";
import { appendFile, chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { requestLogLine } from "./diagnostics.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const runtimeRoot = join(root, ".test-data/local-auth");
const envFile = join(runtimeRoot, "local.env");
const composeFile = join(root, "infrastructure/local-auth/compose.yaml");
const buildOrder = ["auth-service", "kong", "web"];
const secret = (bytes = 32) => randomBytes(bytes).toString("hex");
const evidencePath = (env, step) => join(env.LOCAL_AUTH_DATA, `${step}-${Date.now()}.log`);

// Redact complete lines so a value split between output chunks cannot leak.
function redact(output, env) {
  let safe = output;
  for (const [key, value] of Object.entries(env)) {
    if (/PASSWORD|SECRET|TOKEN|KEY|USERNAME/.test(key) && value) safe = safe.split(value).join("[REDACTED]");
  }
  return safe.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[JWT]")
    .replace(/(tokenAdmin=)[^;\s]+/g, "$1[REDACTED]");
}

async function run(binary, args, { env = {}, quiet = false, evidence, formatLine, timeout = 900000 } = {}) {
  let output = "";
  const consume = (pipe) => {
    let pending = "";
    pipe.setEncoding("utf8");
    const flush = (line) => {
      const safe = formatLine ? formatLine(line) : redact(line, env);
      if (!quiet) process.stdout.write(safe);
      output = (output + safe).slice(-4 * 1024 * 1024);
    };
    pipe.on("data", chunk => {
      pending += chunk;
      const lines = pending.split(/(?<=\n)/);
      pending = lines.pop();
      for (const line of lines) flush(line);
      if (pending.length > 262144) pending = "[oversized output omitted]\n";
    });
    pipe.on("end", () => { if (pending) flush(pending); });
  };
  const code = await new Promise((done, reject) => {
    const child = spawn(binary, args, {
      cwd: root, env: { ...process.env, ...env, COMPOSE_PARALLEL_LIMIT: "1", COMPOSE_BAKE: "false" },
      stdio: ["ignore", "pipe", "pipe"], timeout
    });
    consume(child.stdout);
    consume(child.stderr);
    child.once("error", () => reject(new Error(`${binary} is unavailable or could not start`)));
    child.once("close", status => done(status ?? 1));
  });
  if (evidence) await writeFile(evidence, output, { mode: 0o600 });
  if (code !== 0) throw new Error(`${binary} command failed (exit ${code}); later steps were not started`);
  return output;
}

/** Read only this worktree's generated environment; never print resolved values. */
export async function loadRuntime() {
  if (!existsSync(envFile)) throw new Error("Run node infrastructure/local-auth/local-auth.mjs init first");
  const env = Object.fromEntries((await readFile(envFile, "utf8")).trim().split("\n").map(line => {
    const separator = line.indexOf("=");
    if (separator < 1) throw new Error("Invalid local runtime environment");
    return [line.slice(0, separator), line.slice(separator + 1)];
  }));
  if (!/^thanh-tam-auth-local-[a-f0-9]{8}$/.test(env.LOCAL_AUTH_PROJECT || "")) throw new Error("Invalid local project name");
  const dataDir = join(runtimeRoot, env.LOCAL_AUTH_PROJECT);
  if (env.LOCAL_AUTH_DATA !== dataDir) throw new Error("TLS data must stay inside this worktree's private runtime directory");
  if (env.AUTH_ORIGIN !== `https://localhost:${env.WEB_PORT}` || !/^\d{4,5}$/.test(env.WEB_PORT) || Number(env.WEB_PORT) < 1024 || Number(env.WEB_PORT) > 65535)
    throw new Error("Local Auth requires an HTTPS localhost origin and a valid unprivileged port");
  if (env.AUTH_TRUSTED_PROXY_CIDRS !== `${env.KONG_INTERNAL_IP}/32`) throw new Error("Auth must trust only the exact Kong peer /32");
  return env;
}

const composeArgs = (env) => ["compose", "--parallel", "1", "--project-name", env.LOCAL_AUTH_PROJECT,
  "--env-file", envFile, "-f", composeFile];

// Recovery needs only the stable project identity, never startup settings or Compose interpolation.
async function loadProjectIdentity() {
  const entries = (await readFile(envFile, "utf8")).split(/\r?\n/).filter(line => line.startsWith("LOCAL_AUTH_PROJECT="));
  const project = entries[0]?.slice("LOCAL_AUTH_PROJECT=".length);
  if (entries.length !== 1 || !/^thanh-tam-auth-local-[a-f0-9]{8}$/.test(project || ""))
    throw new Error("Recovery requires exactly one valid local project identity");
  return { LOCAL_AUTH_PROJECT: project, LOCAL_AUTH_DATA: join(runtimeRoot, project) };
}

async function projectResources(env, kind) {
  const filter = `label=com.docker.compose.project=${env.LOCAL_AUTH_PROJECT}`;
  const listing = kind === "container" ? ["ps", "--all", "--quiet", "--no-trunc"] : ["network", "ls", "--quiet", "--no-trunc"];
  const output = await run("docker", [...listing, "--filter", filter], { quiet: true, timeout: 30000 });
  const ids = output.trim() ? output.trim().split(/\s+/) : [];
  if (!ids.every(id => /^[a-f0-9]{64}$/.test(id))) throw new Error("Unexpected Docker resource identity; refusing recovery");
  if (!ids.length) return [];
  const fields = kind === "container"
    ? '"labels":{{json .Config.Labels}},"state":{{json .State.Status}},"health":{{with index .State "Health"}}{{json .Status}}{{else}}null{{end}}'
    : '"labels":{{json .Labels}}';
  const inspected = await run("docker", [kind, "inspect", "--format", `{"id":{{json .Id}},${fields}}`, ...ids], { quiet: true, timeout: 30000 });
  const resources = inspected.trim().split("\n").map(line => JSON.parse(line));
  if (resources.length !== ids.length) throw new Error("Incomplete Docker ownership check; refusing recovery");
  for (const [index, resource] of resources.entries()) {
    const labels = resource.labels || {};
    if (resource.id !== ids[index] || labels["com.docker.compose.project"] !== env.LOCAL_AUTH_PROJECT)
      throw new Error("Docker project ownership mismatch; refusing recovery");
    if (kind === "container") {
      if (labels["com.docker.compose.project.working_dir"] !== dirname(composeFile) ||
          labels["com.docker.compose.project.config_files"] !== composeFile ||
          !["mongo", "mongo-init", ...buildOrder].includes(labels["com.docker.compose.service"]))
        throw new Error("Container belongs to another worktree or profile; refusing recovery");
      if (!["created", "restarting", "running", "removing", "paused", "exited", "dead"].includes(resource.state) ||
          ![null, "starting", "healthy", "unhealthy"].includes(resource.health))
        throw new Error("Unexpected container status; refusing recovery");
    } else if (!["database", "edge", "browser"].includes(labels["com.docker.compose.network"])) {
      throw new Error("Network belongs to another profile; refusing recovery");
    }
  }
  return resources;
}

async function recover(command) {
  const env = await loadProjectIdentity();
  const containers = await projectResources(env, "container");
  const networks = command === "down" ? await projectResources(env, "network") : [];
  let summary;
  if (command === "status") {
    summary = containers.map(item => `${item.labels["com.docker.compose.service"]}: ${item.state}${item.health ? ` (${item.health})` : ""}\n`).join("") || "No containers for the local Auth project.\n";
  } else {
    if (containers.some(item => item.state === "removing"))
      throw new Error("A local Auth container is already being removed; retry down after Docker finishes");
    let logs = "";
    for (const item of containers) {
      logs += await run("docker", ["logs", "--tail", "200", item.id], { quiet: true, formatLine: requestLogLine, timeout: 30000 })
        .catch(() => { console.error("Could not capture container logs; continuing project-scoped shutdown"); return ""; });
    }
    await writeFile(evidencePath(env, "runtime"), logs, { mode: 0o600 })
      .catch(() => console.error("Could not save runtime evidence; continuing project-scoped shutdown"));
    const active = containers.filter(item => ["restarting", "running"].includes(item.state));
    const paused = containers.filter(item => item.state === "paused");
    const removable = containers.filter(item => ["created", "exited"].includes(item.state));
    const dead = containers.filter(item => item.state === "dead");
    for (const item of paused)
      await run("docker", ["unpause", item.id], { quiet: true, timeout: 30000 });
    const stoppable = [...active, ...paused];
    if (stoppable.length)
      await run("docker", ["stop", "--time", "10", ...stoppable.map(item => item.id)], { quiet: true, timeout: 30000 + 10000 * stoppable.length });
    const removableIds = [...stoppable, ...removable].map(item => item.id);
    if (removableIds.length) await run("docker", ["rm", ...removableIds], { quiet: true, timeout: 30000 });
    if (dead.length) await run("docker", ["rm", "--force", ...dead.map(item => item.id)], { quiet: true, timeout: 30000 });
    if (networks.length) await run("docker", ["network", "rm", ...networks.map(item => item.id)], { quiet: true, timeout: 30000 });
    summary = `Removed ${containers.length} project containers and ${networks.length} project networks; volumes retained.\n`;
  }
  process.stdout.write(summary);
  await writeFile(evidencePath(env, command), summary, { mode: 0o600 })
    .catch(() => console.error("Could not save lifecycle evidence; Docker operation completed"));
}

async function generateCertificates(dataDir) {
  const caKey = join(dataDir, "ca-key.pem");
  const ca = join(dataDir, "ca.pem");
  const key = join(dataDir, "key.pem");
  const cert = join(dataDir, "cert.pem");
  await run("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "30",
    "-keyout", caKey, "-out", ca, "-subj", "/CN=Local Auth Development CA",
    "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign,cRLSign"], { quiet: true });
  await run("openssl", ["req", "-new", "-newkey", "rsa:2048", "-nodes", "-keyout", key,
    "-out", join(dataDir, "server.csr"), "-subj", "/CN=localhost"], { quiet: true });
  const extensions = join(dataDir, "server.ext");
  await writeFile(extensions, "basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:localhost,DNS:kong,IP:127.0.0.1\n", { mode: 0o600 });
  await run("openssl", ["x509", "-req", "-in", join(dataDir, "server.csr"), "-CA", ca,
    "-CAkey", caKey, "-CAcreateserial", "-out", cert, "-days", "7", "-sha256", "-extfile", extensions], { quiet: true });
  await chmod(caKey, 0o600);
  // Parent is 0700; only these individual read-only mounts are shared with container users.
  for (const file of [ca, key, cert]) await chmod(file, 0o644);
}

async function init() {
  await mkdir(runtimeRoot, { recursive: true, mode: 0o700 });
  if (existsSync(envFile)) throw new Error("Runtime already initialized; credentials will not be overwritten");
  const project = `thanh-tam-auth-local-${secret(4)}`;
  const dataDir = join(runtimeRoot, project);
  await mkdir(dataDir, { mode: 0o700 });
  const prefix = `172.${randomInt(28, 32)}.${randomInt(20, 240)}`;
  const env = {
    LOCAL_AUTH_PROJECT: project, LOCAL_AUTH_DATA: dataDir,
    MONGO_USERNAME: `bootstrap_${secret(6)}`, MONGO_PASSWORD: secret(), MONGO_REPLICA_KEY: secret(),
    AUTH_MONGO_USERNAME: `auth_${secret(6)}`, AUTH_MONGO_PASSWORD: secret(),
    JWT_SECRET: secret(), AUTH_TENANT_TOKEN: secret(), AUTH_MFA_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    SUPER_ADMIN_ID: secret(12), SUPER_ADMIN_EMAIL: "superadmin@local.example.com", SUPER_ADMIN_PASSWORD: secret(24),
    EDGE_SUBNET: `${prefix}.0/24`, KONG_INTERNAL_IP: `${prefix}.2`, AUTH_INTERNAL_IP: `${prefix}.3`, WEB_INTERNAL_IP: `${prefix}.4`,
    AUTH_TRUSTED_PROXY_CIDRS: `${prefix}.2/32`, AUTH_ORIGIN: "https://localhost:3043", WEB_PORT: "3043",
    KONG_IMAGE: "kong:3.9.1@sha256:76c14b93e989f7f4418039f7f9789ca32564016211c86ac1a18022f4788e7b9c"
  };
  await generateCertificates(dataDir);
  await writeFile(envFile, Object.entries(env).map(([key, value]) => `${key}=${value}`).join("\n") + "\n", { mode: 0o600, flag: "wx" });
  console.log("Local Auth initialized; credentials remain in the ignored private runtime directory.");
  console.log(`Local CA: ${join(dataDir, "ca.pem")}`);
}

async function check() {
  const env = await loadRuntime();
  const production = await readFile(join(root, "infrastructure/gateway/kong/kong.yml"), "utf8");
  const section = production.split("\n  - name: auth-service\n")[1]?.split("\n  - name: ")[0];
  const local = await readFile(join(root, "infrastructure/local-auth/kong.yml"), "utf8");
  const expected = '_format_version: "3.0"\n_transform: true\n\nservices:\n  - name: auth-service\n' + (section || "").trimEnd() + "\n";
  if (!section || local !== expected) throw new Error("Local Auth routes drifted from the checked-out main contract; reconcile before starting");
  await run("docker", [...composeArgs(env), "config", "--quiet"], { env });
  for (const host of ["localhost", "kong"]) await run("openssl", ["verify", "-CAfile", join(env.LOCAL_AUTH_DATA, "ca.pem"),
    "-verify_hostname", host, join(env.LOCAL_AUTH_DATA, "cert.pem")], { quiet: true });
  await run("openssl", ["x509", "-in", join(env.LOCAL_AUTH_DATA, "cert.pem"), "-noout", "-checkend", "0"], { quiet: true });
  console.log("Local Auth configuration, exact routes and TLS checks passed.");
  return env;
}

async function main() {
  const [command = "status", ...extra] = process.argv.slice(2);
  if (command === "build") {
    if (extra.length > 1 || (extra.length && !buildOrder.includes(extra[0]))) throw new Error("Use build [auth-service|kong|web]");
    const env = await check();
    for (const service of extra.length ? extra : buildOrder) {
      console.log(`Building ${service} only (Compose parallelism 1).`);
      const log = join(env.LOCAL_AUTH_DATA, "build-order.log");
      await appendFile(log, `${new Date().toISOString()} START ${service}\n`, { mode: 0o600 });
      try {
        await run("docker", [...composeArgs(env), "build", service], { env, evidence: evidencePath(env, `build-${service}`) });
        await appendFile(log, `${new Date().toISOString()} PASS ${service}\n`);
      } catch (error) {
        await appendFile(log, `${new Date().toISOString()} FAIL ${service}\n`);
        throw error;
      }
    }
    return;
  }
  if (extra.length) throw new Error("This command does not accept additional arguments");
  if (command === "init") return init();
  if (command === "check") return check();
  if (command === "up") {
    const env = await check();
    // Pull only the pinned database image. Application images must already exist.
    await run("docker", [...composeArgs(env), "pull", "--policy", "missing", "mongo"], { env, evidence: evidencePath(env, "pull") });
    await run("docker", [...composeArgs(env), "up", "-d", "--no-build", "--pull", "never", "--wait", "--wait-timeout", "240"], { env, evidence: evidencePath(env, "up"), timeout: 300000 });
    console.log(`Local Auth is ready at ${env.AUTH_ORIGIN}.`);
    return;
  }
  if (command === "smoke") {
    const env = await check();
    const { smoke } = await import("./smoke.mjs");
    return smoke(env);
  }
  if (command !== "status" && command !== "down") throw new Error("Use init, check, build [service], up, status, smoke or down");
  return recover(command);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
