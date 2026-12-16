import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const profile = join(root, "infrastructure/local-auth");

export async function command(binary, args, options = {}) {
  return new Promise((done, reject) => {
    const child = spawn(binary, args, { cwd: root, env: process.env, stdio: ["ignore", "pipe", "pipe"], timeout: 30000, ...options });
    let output = "";
    for (const pipe of [child.stdout, child.stderr]) {
      pipe.setEncoding("utf8");
      pipe.on("data", part => { output += part; });
    }
    child.once("error", reject);
    child.once("close", code => done({ code: code ?? 1, output }));
  });
}

export async function docker(args, options) {
  const result = await command("docker", args, options);
  assert.equal(result.code, 0, `Docker ${args[0]} failed`);
  return result.output.trim();
}

export async function temporaryDirectory(t) {
  await mkdir(join(root, ".test-data"), { recursive: true });
  const path = await mkdtemp(join(root, ".test-data/local-auth-regression-"));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}

export async function cliFixture(t) {
  const directory = await temporaryDirectory(t);
  const target = join(directory, "infrastructure/local-auth");
  await mkdir(target, { recursive: true });
  // Include helpers as the CLI gains local modules; copy no credentials or generated state.
  for (const file of ["local-auth.mjs", "diagnostics.mjs"]) await copyFile(join(profile, file), join(target, file));
  return { directory, target, script: join(target, "local-auth.mjs") };
}

export async function runtimeFixture(t, overrides = {}) {
  const fixture = await cliFixture(t);
  const project = "thanh-tam-auth-local-1234abcd";
  const runtime = join(fixture.directory, ".test-data/local-auth");
  const data = join(runtime, project);
  await mkdir(data, { recursive: true, mode: 0o700 });
  const envFile = join(runtime, "local.env");
  const env = {
    LOCAL_AUTH_PROJECT: project, LOCAL_AUTH_DATA: data, AUTH_ORIGIN: "https://localhost:3043", WEB_PORT: "3043",
    KONG_INTERNAL_IP: "172.30.50.2", AUTH_TRUSTED_PROXY_CIDRS: "172.30.50.2/32", JWT_SECRET: "synthetic-startup-value", ...overrides
  };
  await writeFile(envFile, Object.entries(env).map(([key, value]) => `${key}=${value}`).join("\n") + "\n", { mode: 0o600 });
  return { ...fixture, project, data, envFile, env };
}

export async function fakeDocker(fixture, resources = {}) {
  const container = "a".repeat(64);
  const network = "b".repeat(64);
  const composeLabels = {
    "com.docker.compose.project": fixture.project,
    "com.docker.compose.project.working_dir": fixture.target,
    "com.docker.compose.project.config_files": join(fixture.target, "compose.yaml"),
    "com.docker.compose.service": "web"
  };
  const containers = resources.containers ?? [{ id: container, labels: composeLabels, state: "running", health: "healthy" }];
  const networks = resources.networks ?? [{ id: network, labels: {
    "com.docker.compose.project": fixture.project, "com.docker.compose.network": "edge"
  } }];
  const callsFile = join(fixture.directory, "docker-calls.jsonl");
  const bin = join(fixture.directory, "bin");
  await mkdir(bin);
  await writeFile(join(bin, "docker"), `#!/usr/bin/env node
const { appendFileSync } = require("node:fs");
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(callsFile)}, JSON.stringify(args) + "\\n");
const containers = ${JSON.stringify(containers)};
const networks = ${JSON.stringify(networks)};
if (args[0] === "ps") console.log(containers.map(item => item.id).join("\\n"));
else if (args[0] === "network" && args[1] === "ls") console.log(networks.map(item => item.id).join("\\n"));
else if (args[1] === "inspect") console.log((args[0] === "container" ? containers : networks).map(item => JSON.stringify(item)).join("\\n"));
else if (args[0] === "logs") {
 process.stdout.write('request: "GET /api/v1/auth/me?token=unknown-private-marker HTTP/1.1"\\n');
 process.stderr.write('referrer: https://localhost/?secret=unknown-private-marker\\n');
 process.stdout.write('local_auth_http method=GET status=502 duration=0.001\\n');
} else if (!["stop", "unpause", "rm"].includes(args[0]) && !(args[0] === "network" && args[1] === "rm")) process.exitCode = 1;
`, { mode: 0o700 });
  return {
    container, network, composeLabels,
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    calls: async () => (await readFile(callsFile, "utf8").catch(() => "")).trim().split("\n").filter(Boolean).map(line => JSON.parse(line))
  };
}
