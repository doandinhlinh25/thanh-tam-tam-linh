import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const vite = fileURLToPath(new URL("../node_modules/vite/bin/vite.js", import.meta.url));
const playwright = fileURLToPath(new URL("../node_modules/playwright/cli.js", import.meta.url));
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("FE_E2E_") && !key.startsWith("VITE_") && !key.startsWith("DEV_") && !["DEBUG", "PWDEBUG", "PLAYWRIGHT_NO_COPY_PROMPT"].includes(key)));
async function listen(server) { server.listen(0, "127.0.0.1"); await once(server, "listening"); return server.address().port; }
function child(args, env) {
  const process = spawn(globalThis.process.execPath, args, { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  const chunks = []; process.stdout.on("data", value => chunks.push(value)); process.stderr.on("data", value => chunks.push(value));
  return { process, output: () => Buffer.concat(chunks) };
}
async function stop(process) {
  if (process.exitCode !== null || process.signalCode !== null) return;
  const exited = once(process, "exit"); process.kill("SIGTERM");
  const timer = setTimeout(() => process.kill("SIGKILL"), 4000);
  try { await exited; } finally { clearTimeout(timer); }
}
async function files(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  return (await Promise.all(entries.map(entry => entry.isDirectory() ? files(join(directory, entry.name)) : [join(directory, entry.name)]))).flat();
}

for (const mode of ["expectation-failure", "test-timeout"]) {
  test(`live ${mode} records no credential-bearing artifacts or reporter output`, { timeout: 35_000 }, async t => {
    const directory = await mkdtemp(join(tmpdir(), "fe-live-artifacts-"));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const password = "Synthetic-" + randomBytes(16).toString("hex");
    const recovery = randomBytes(16).toString("base64url");
    const email = randomBytes(8).toString("hex") + "@example.test";
    const cookie = randomBytes(24).toString("base64url");
    let factorPosts = 0;
    const upstream = createServer((request, response) => {
      const path = new URL(request.url, "http://fixture").pathname;
      if (path.endsWith("/login/2fa")) { factorPosts += 1; request.resume(); return; }
      response.setHeader("Content-Type", "application/json");
      // A synthetic diagnostic cookie checks output channels too; it grants no session.
      response.setHeader("Set-Cookie", `diagnostic=${cookie}; HttpOnly; SameSite=Strict; Path=/`);
      if (path.endsWith("/login")) {
        request.resume(); response.statusCode = 202;
        response.end(JSON.stringify({ code: "success", data: { mfaRequired: true, challengeToken: "c".repeat(43), expiresIn: 300 } })); return;
      }
      response.statusCode = 401; response.end(JSON.stringify({ code: "error", message: "Synthetic anonymous fixture" }));
    });
    const port = await listen(upstream);
    t.after(() => { upstream.closeAllConnections(); return new Promise(resolve => upstream.close(resolve)); });
    // Read Vite's own dynamic port instead of borrowing a user server or racing a reserved port.
    const env = { ...cleanEnv(), VITE_REAL_AUTH_ENABLED: "true", VITE_PUBLIC_API_BASE_URL: "", DEV_GATEWAY_UPSTREAM: `http://127.0.0.1:${port}`, DEV_TLS_CERT_FILE: "", DEV_TLS_KEY_FILE: "", NO_COLOR: "1" };
    const server = child([vite, "--host", "127.0.0.1", "--port", "0"], env);
    t.after(() => stop(server.process));
    let origin;
    for (const deadline = Date.now() + 12_000; Date.now() < deadline;) {
      origin = server.output().toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (origin) break;
      assert.equal(server.process.exitCode, null, "Disposable Vite must start");
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.ok(origin, "Disposable Vite origin must be available");
    const run = child([playwright, "test", "--config=playwright.live.config.ts", "--grep=issued account", "--reporter=line", "--workers=1", `--timeout=${mode === "test-timeout" ? 3500 : 15000}`, `--output=${directory}`], {
      ...env, FE_E2E_BASE_URL: origin, FE_E2E_EMAIL: email, FE_E2E_PASSWORD: password, FE_E2E_RECOVERY_CODE: recovery,
    });
    t.after(() => stop(run.process));
    const [exit] = await once(run.process, "exit");
    assert.equal(exit, 1, "The synthetic pending MFA must fail, not pass or skip");
    assert.equal(factorPosts, 1, "The factor request must be exercised exactly once");
    const output = run.output();
    const artifactPaths = await files(directory);
    const allOutput = [output, server.output(), ...await Promise.all(artifactPaths.map(path => readFile(path)))];
    for (const value of [password, recovery, email, cookie]) {
      // Avoid assertions that print raw artifact contents or the sentinel on failure.
      assert.equal(allOutput.some(buffer => buffer.includes(value)), false, "Credential sentinel reached diagnostics");
    }
    for (const path of artifactPaths) {
      assert.equal(/\.(zip|png|webm|har)$/.test(path), false, "Live failure must not create credential-bearing captures");
      if (path.endsWith("error-context.md")) assert.equal((await readFile(path, "utf8")).includes("# Page snapshot"), false, "Live failure must omit the automatic page snapshot");
    }
    assert.equal(output.toString().includes(mode === "test-timeout" ? "Test timeout of" : "credential-bearing diagnostics were not recorded"), true, "Expected failure phase must be exercised");
  });
}
