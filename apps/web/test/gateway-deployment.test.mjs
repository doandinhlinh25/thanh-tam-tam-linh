import test from "node:test";
import assert from "node:assert/strict";
import { createServer as httpServer } from "node:http";
import { createServer as httpsServer, request as httpsRequest } from "node:https";
import { createServer as netServer } from "node:net";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { once } from "node:events";

const root = fileURLToPath(new URL("../", import.meta.url));
const vite = fileURLToPath(new URL("../node_modules/vite/bin/vite.js", import.meta.url));
const cleanEnv = { VITE_REAL_AUTH_ENABLED: "false", VITE_PUBLIC_API_BASE_URL: "", DEV_GATEWAY_UPSTREAM: "", DEV_TLS_CERT_FILE: "", DEV_TLS_KEY_FILE: "" };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function listen(server, host = "127.0.0.1") { server.listen(0, host); await once(server, "listening"); return server.address().port; }
async function freePort() { const server = netServer(); const port = await listen(server); await new Promise(resolve => server.close(resolve)); return port; }
async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const ended = once(child, "exit"); child.kill("SIGTERM");
  let timer;
  await Promise.race([ended, new Promise(resolve => { timer = setTimeout(() => { child.kill("SIGKILL"); resolve(); }, 4000); })]);
  clearTimeout(timer);
}
function request(url, { ca, ...options } = {}) {
  if (url.startsWith("https:")) return new Promise((resolve, reject) => {
    const req = httpsRequest(url, { ca, ...options }, response => {
      let body = ""; response.on("data", part => { body += part; });
      response.on("end", () => resolve({ status: response.statusCode, headers: response.headers, body }));
    });
    req.on("error", reject); req.setTimeout(2000, () => req.destroy(new Error("fixture request timeout"))); req.end(options.body);
  });
  return fetch(url, { ...options, signal: AbortSignal.timeout(2000) }).then(async response => ({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() }));
}
async function startVite(t, overrides = {}, ca) {
  const port = await freePort();
  const child = spawn(process.execPath, [vite, "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { cwd: root, env: { ...process.env, ...cleanEnv, ...overrides }, stdio: ["ignore", "pipe", "pipe"] });
  let output = ""; child.stdout.on("data", part => { output += part; }); child.stderr.on("data", part => { output += part; });
  t.after(() => stop(child));
  const origin = `${overrides.DEV_TLS_CERT_FILE ? "https" : "http"}://127.0.0.1:${port}`;
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error("Vite did not start: " + output);
    try { if ((await request(origin, { ca })).status === 200) return origin; } catch { /* Wait only for this disposable server. */ }
    await pause(75);
  }
  throw new Error("Disposable Vite server was not ready: " + output);
}
async function tlsFixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "fe-gateway-tls-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const certFile = join(directory, "cert.pem"); const keyFile = join(directory, "key.pem");
  const generated = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-keyout", keyFile, "-out", certFile, "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1"], { encoding: "utf8" });
  assert.equal(generated.status, 0, "OpenSSL is required for disposable TLS evidence");
  return { certFile, keyFile, cert: await readFile(certFile), key: await readFile(keyFile) };
}
const cookie = "tokenAdmin=synthetic-gateway-fixture; HttpOnly; Secure; SameSite=Strict; Path=/";
function echo(req, res) {
  let bytes = 0; let body = "";
  req.on("data", part => {
    bytes += part.length;
    if (bytes <= 4096) body += part;
  });
  req.on("end", () => {
    res.setHeader("Set-Cookie", cookie); res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      path: req.url, method: req.method, origin: req.headers.origin,
      cookie: req.headers.cookie, csrf: req.headers["x-csrf-token"],
      ...(req.headers["idempotency-key"] ? { idempotencyKey: req.headers["idempotency-key"] } : {}),
      ...(bytes > 4096 ? { bodyBytes: bytes } : { body }),
    }));
  });
}
async function verifyProxy(origin, ca) {
  const result = await request(origin + "/api/v1/auth/me?fixture=1", { ca, headers: { Origin: "https://frontend.example.test", Cookie: "tokenAdmin=synthetic-input", "X-CSRF-Token": "synthetic-csrf" } });
  assert.equal(result.status, 200);
  assert.deepEqual(JSON.parse(result.body), { path: "/api/v1/auth/me?fixture=1", method: "GET", origin: "https://frontend.example.test", cookie: "tokenAdmin=synthetic-input", csrf: "synthetic-csrf", body: "" });
  assert.equal([result.headers["set-cookie"]].flat()[0], cookie);
  // Nested Nginx locations must still proxy both the collection and the source bytes.
  for (const path of ["/api/v1/personal-documents?page=1", "/api/v1/personal-documents/177b0254-960d-4cc3-9471-800223962441/content"]) {
    const file = await request(origin + path, { ca });
    assert.equal(file.status, 200);
    assert.equal(JSON.parse(file.body).path, path);
  }
  const body = JSON.stringify({ fixture: "synthetic-write" });
  const mutation = await request(origin + "/api/v1/auth/logout?fixture=1", { ca, method: "POST", body, headers: { Origin: "https://frontend.example.test", Cookie: "tokenAdmin=synthetic-input", "X-CSRF-Token": "synthetic-csrf", "Content-Type": "application/json" } });
  assert.equal(mutation.status, 200);
  assert.deepEqual(JSON.parse(mutation.body), { path: "/api/v1/auth/logout?fixture=1", method: "POST", origin: "https://frontend.example.test", cookie: "tokenAdmin=synthetic-input", csrf: "synthetic-csrf", body });
  const advancePath = `/api/v1/tenants/507f1f77bcf86cd799439011/evaluation-runs/evr-${"b".repeat(64)}/advance`;
  const advanceBody = JSON.stringify({ expectedIndex: 0 });
  const advance = await request(origin + advancePath, { ca, method: "POST", body: advanceBody, headers: { Origin: "https://frontend.example.test", Cookie: "tokenAdmin=synthetic-input", "X-CSRF-Token": "synthetic-csrf", "X-Tenant-Id": "507f1f77bcf86cd799439011", "Content-Type": "application/json" } });
  assert.equal(advance.status, 200);
  assert.deepEqual(JSON.parse(advance.body), { path: advancePath, method: "POST", origin: "https://frontend.example.test", cookie: "tokenAdmin=synthetic-input", csrf: "synthetic-csrf", body: advanceBody });
  // Verify >1 MiB upload body and Idempotency-Key pass-through (exceeds Nginx default 1 MiB limit).
  const largePayload = Buffer.alloc(1_500_000, 0x25);
  const upload = await request(origin + "/api/v1/courses/507f1f77bcf86cd799439021/documents", {
    ca, method: "POST", body: largePayload,
    headers: { Origin: "https://frontend.example.test", Cookie: "tokenAdmin=synthetic-input", "X-CSRF-Token": "synthetic-csrf", "Idempotency-Key": "upload:proxy-fixture-1", "Content-Type": "application/octet-stream" },
  });
  assert.equal(upload.status, 200);
  assert.deepEqual(JSON.parse(upload.body), {
    path: "/api/v1/courses/507f1f77bcf86cd799439021/documents", method: "POST",
    origin: "https://frontend.example.test", cookie: "tokenAdmin=synthetic-input",
    csrf: "synthetic-csrf", idempotencyKey: "upload:proxy-fixture-1", bodyBytes: 1_500_000,
  });
}

test("Vite same-origin proxy preserves public API paths, Origin, cookies and CSRF", async t => {
  const upstream = httpServer(echo); const port = await listen(upstream); t.after(() => new Promise(resolve => upstream.close(resolve)));
  const origin = await startVite(t, { DEV_GATEWAY_UPSTREAM: `http://127.0.0.1:${port}/` });
  await verifyProxy(origin);
});
test("Vite verifies the upstream CA and supports a verified HTTPS browser origin", async t => {
  const tls = await tlsFixture(t);
  const upstream = httpsServer(tls, echo); const port = await listen(upstream); t.after(() => new Promise(resolve => upstream.close(resolve)));
  const origin = await startVite(t, { DEV_GATEWAY_UPSTREAM: `https://127.0.0.1:${port}`, DEV_TLS_CERT_FILE: tls.certFile, DEV_TLS_KEY_FILE: tls.keyFile, NODE_EXTRA_CA_CERTS: tls.certFile }, tls.cert);
  await verifyProxy(origin, tls.cert);
});
test("Vite rejects an untrusted upstream certificate without proxying credentialed requests", async t => {
  const tls = await tlsFixture(t); let received = 0;
  const upstream = httpsServer(tls, (req, res) => { received += 1; echo(req, res); });
  const port = await listen(upstream); t.after(() => new Promise(resolve => upstream.close(resolve)));
  const origin = await startVite(t, { DEV_GATEWAY_UPSTREAM: `https://127.0.0.1:${port}`, NODE_EXTRA_CA_CERTS: "" });
  const response = await request(origin + "/api/v1/auth/me", { headers: { Cookie: "tokenAdmin=synthetic-input" } });
  assert.ok(response.status >= 500); assert.equal(received, 0);
});
test("Vite refuses invalid public/dev origins and incomplete TLS configuration", async () => {
  for (const overrides of [
    { VITE_PUBLIC_API_BASE_URL: "https://gateway.example.test/api" },
    { DEV_GATEWAY_UPSTREAM: "https://user:synthetic-secret@gateway.example.test" },
    { DEV_TLS_CERT_FILE: "/nonexistent/cert.pem" },
    { DEV_TLS_CERT_FILE: "/nonexistent/cert.pem", DEV_TLS_KEY_FILE: "/nonexistent/key.pem" },
  ]) {
    const child = spawn(process.execPath, [vite, "--host", "127.0.0.1", "--port", String(await freePort()), "--strictPort"], { cwd: root, env: { ...process.env, ...cleanEnv, ...overrides }, stdio: ["ignore", "pipe", "pipe"] });
    let output = ""; child.stdout.on("data", part => { output += part; }); child.stderr.on("data", part => { output += part; });
    const timeout = setTimeout(() => child.kill("SIGKILL"), 10000);
    const [code] = await once(child, "exit"); clearTimeout(timeout);
    assert.equal(code, 1); assert.doesNotMatch(output, /synthetic-secret/);
  }
});

// Explicit image opt-in keeps config-only checks usable without silently claiming Docker evidence.
const image = process.env.FE_GATEWAY_IMAGE;
const containerOptions = { skip: image ? false : "BLOCKED: set FE_GATEWAY_IMAGE to the freshly built FE image for Docker evidence" };
function docker(args) { return spawnSync("docker", args, { encoding: "utf8", timeout: 20000, maxBuffer: 2 * 1024 * 1024 }); }
async function startNginx(t, env, mounts = []) {
  assert.equal(docker(["image", "inspect", image]).status, 0, "Build FE_GATEWAY_IMAGE before running container checks");
  const run = docker(["run", "--rm", "-d", "--memory", "96m", "--cpus", "1", "-p", "127.0.0.1::80", "--add-host", "host.docker.internal:host-gateway", ...Object.entries(env).flatMap(([key, value]) => ["-e", `${key}=${value}`]), ...mounts.flatMap(value => ["--mount", value]), image]);
  assert.equal(run.status, 0, run.stderr);
  const id = run.stdout.trim(); assert.match(id, /^[a-f0-9]{64}$/);
  t.after(() => { docker(["stop", "--time", "2", id]); });
  const mapped = docker(["port", id, "80/tcp"]);
  const port = mapped.stdout.match(/:(\d+)\s*$/)?.[1];
  assert.ok(port, "Disposable Nginx port must be bound to loopback");
  const origin = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    try { if ((await request(origin + "/healthz")).status === 200) return origin; } catch { /* Wait for the owned test container only. */ }
    await pause(75);
  }
  throw new Error("Disposable Nginx failed startup: " + docker(["logs", id]).stdout + docker(["logs", id]).stderr);
}
test("Nginx template preserves runtime variables, normalizes origin slash and refuses malformed config", containerOptions, () => {
  const parsed = docker(["run", "--rm", "--network", "none", "-e", "GATEWAY_UPSTREAM=http://127.0.0.1:9/", "-e", "http_host=do-not-substitute", "-e", "scheme=do-not-substitute", image, "nginx", "-T"]);
  assert.equal(parsed.status, 0, parsed.stderr);
  assert.match(parsed.stdout, /proxy_pass http:\/\/127\.0\.0\.1:9;/);
  assert.match(parsed.stdout, /proxy_set_header Host \$http_host;/);
  assert.match(parsed.stdout, /proxy_set_header X-Forwarded-Proto \$scheme;/);
  assert.match(parsed.stdout, /client_max_body_size 21m;/);
  assert.match(parsed.stdout, /proxy_read_timeout 30s;/);
  assert.match(parsed.stdout, /proxy_send_timeout 30s;/);
  assert.match(parsed.stdout, /conversation-library/);
  assert.match(parsed.stdout, /proxy_read_timeout 25s;/);
  assert.match(parsed.stdout, /proxy_ssl_verify on;/); assert.match(parsed.stdout, /proxy_next_upstream off;/);
  assert.match(parsed.stdout, /evaluation-runs\/evr-\[a-f0-9\]\{64\}\/advance\$"[\s\S]*proxy_read_timeout 65s;/);
  assert.match(parsed.stdout, /location ~ "\^\/api\/v1\/tenants\/\[a-f0-9\]\{24\}\/ai-usage\$"[\s\S]*proxy_read_timeout 30s;/);
  assert.match(parsed.stdout, /location ~ "\^\/api\/v1\/tenants\/\[a-f0-9\]\{24\}\/activity\(\/\(export\|\[a-f0-9\]\{24\}\)\)\?\$"[\s\S]*proxy_read_timeout 25s;/);
  assert.match(parsed.stdout, /location ~ "\^\/api\/v1\/courses\/\[a-f0-9\]\{24\}\/documents\/\[A-Za-z0-9_-\]\{1,128\}\/versions/);
  assert.match(parsed.stdout, /proxy_read_timeout 185s;/); assert.match(parsed.stdout, /proxy_send_timeout 185s;/);
  assert.match(parsed.stdout, /location ~ "\^\/api\/v1\/courses\/\[a-f0-9\]\{24\}\/chat\$"[\s\S]*?client_max_body_size 64k;[\s\S]*?proxy_read_timeout 95s;/);
  for (const value of ["ftp://127.0.0.1", "https://user:synthetic-secret@gateway.example.test", "http://127.0.0.1/api", "http://127.0.0.1:70000", "http://127.0.0.1\n;return 200", "http://127.0.0.1/?query"]) {
    const failed = docker(["run", "--rm", "--network", "none", "-e", `GATEWAY_UPSTREAM=${value}`, image, "nginx", "-t"]);
    assert.notEqual(failed.status, 0); assert.doesNotMatch(failed.stdout + failed.stderr, /synthetic-secret/);
  }
  for (const badEnv of ["GATEWAY_TLS_SERVER_NAME=localhost;return 200", "GATEWAY_TLS_CA_FILE=/nonexistent/ca.pem"]) {
    const failed = docker(["run", "--rm", "--network", "none", "-e", "GATEWAY_UPSTREAM=https://127.0.0.1:9", "-e", badEnv, image, "nginx", "-t"]);
    assert.notEqual(failed.status, 0);
  }
});
test("Nginx same-origin HTTP gateway proxy retains request/response boundary", containerOptions, async t => {
  const upstream = httpServer(echo); const port = await listen(upstream, "0.0.0.0"); t.after(() => new Promise(resolve => upstream.close(resolve)));
  const origin = await startNginx(t, { GATEWAY_UPSTREAM: `http://host.docker.internal:${port}/` });
  await verifyProxy(origin);
  const body = "a".repeat(1024 * 1024 + 1);
  const upload = await request(origin + "/api/v1/personal-documents", { method: "POST", body });
  assert.equal(upload.status, 200);
  assert.equal(JSON.parse(upload.body).body.length, body.length);
  const versionReplace = await request(origin + "/api/v1/courses/aaaaaaaaaaaaaaaaaaaaaaaa/documents/doc-1/versions", { method: "POST", body });
  assert.equal(versionReplace.status, 200);
  assert.equal(JSON.parse(versionReplace.body).body.length, body.length);
  assert.equal((await request(origin + "/api/v1/auth/logout", { method: "POST", body })).status, 413);
  const fallback = await request(origin + "/signup"); assert.equal(fallback.status, 200); assert.match(fallback.body, /<div id="root">/);
});
test("Nginx proxies conversation-library list, PATCH and export routes", containerOptions, async t => {
  const upstream = httpServer(echo); const port = await listen(upstream, "0.0.0.0"); t.after(() => new Promise(resolve => upstream.close(resolve)));
  const origin = await startNginx(t, { GATEWAY_UPSTREAM: `http://host.docker.internal:${port}/` });
  const convList = await request(origin + "/api/v1/conversation-library?q=test&archived=active", {
    headers: { Cookie: "tokenAdmin=synthetic-input", "X-Tenant-Id": "676500000000000000000001" },
  });
  assert.equal(convList.status, 200);
  assert.equal(JSON.parse(convList.body).path, "/api/v1/conversation-library?q=test&archived=active");
  assert.equal(JSON.parse(convList.body).cookie, "tokenAdmin=synthetic-input");
  const convPatch = await request(origin + "/api/v1/conversation-library/conv-123", {
    method: "PATCH",
    headers: {
      Cookie: "tokenAdmin=synthetic-input",
      Origin: origin,
      "X-CSRF-Token": "synthetic-csrf",
      "X-Tenant-Id": "676500000000000000000001",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ revision: 1, pinned: true }),
  });
  assert.equal(convPatch.status, 200);
  assert.equal(JSON.parse(convPatch.body).method, "PATCH");
  assert.equal(JSON.parse(convPatch.body).csrf, "synthetic-csrf");
  assert.equal(JSON.parse(convPatch.body).origin, origin);
  assert.equal(JSON.parse(convPatch.body).cookie, "tokenAdmin=synthetic-input");
  const convExport = await request(origin + "/api/v1/conversation-library/conv-123/export?format=txt", {
    headers: { Cookie: "tokenAdmin=synthetic-input", "X-Tenant-Id": "676500000000000000000001" },
  });
  assert.equal(convExport.status, 200);
  assert.equal(JSON.parse(convExport.body).path, "/api/v1/conversation-library/conv-123/export?format=txt");
  assert.equal(JSON.parse(convExport.body).cookie, "tokenAdmin=synthetic-input");
});
test("Nginx HTTPS gateway proxy trusts the mounted CA and checks the configured TLS name", containerOptions, async t => {
  const tls = await tlsFixture(t);
  const upstream = httpsServer(tls, echo); const port = await listen(upstream, "0.0.0.0"); t.after(() => new Promise(resolve => upstream.close(resolve)));
  const origin = await startNginx(t, { GATEWAY_UPSTREAM: `https://host.docker.internal:${port}`, GATEWAY_TLS_SERVER_NAME: "localhost", GATEWAY_TLS_CA_FILE: "/run/fixture-ca.pem" }, [`type=bind,src=${tls.certFile},dst=/run/fixture-ca.pem,readonly`]);
  await verifyProxy(origin);
});
test("Nginx rejects an untrusted HTTPS gateway before an HTTP request reaches it", containerOptions, async t => {
  const tls = await tlsFixture(t); let received = 0;
  const upstream = httpsServer(tls, (req, res) => { received += 1; echo(req, res); });
  const port = await listen(upstream, "0.0.0.0"); t.after(() => new Promise(resolve => upstream.close(resolve)));
  const origin = await startNginx(t, { GATEWAY_UPSTREAM: `https://host.docker.internal:${port}`, GATEWAY_TLS_SERVER_NAME: "localhost" });
  const result = await request(origin + "/api/v1/auth/me", { headers: { Cookie: "tokenAdmin=synthetic-input" } });
  assert.equal(result.status, 502); assert.equal(received, 0);
});

test("Nginx template configures 30s read timeout for scoped AI usage reporting endpoint", async () => {
  const template = await readFile(join(root, "nginx/default.conf.template"), "utf8");
  assert.match(template, /location ~ "\^\/api\/v1\/tenants\/\[a-f0-9\]\{24\}\/ai-usage\$"[\s\S]*proxy_read_timeout 30s;/);
});

test("Nginx template configures 25s read timeout for tenant activity audit endpoints", async () => {
  const template = await readFile(join(root, "nginx/default.conf.template"), "utf8");
  assert.match(template, /location ~ "\^\/api\/v1\/tenants\/\[a-f0-9\]\{24\}\/activity\(\/\(export\|\[a-f0-9\]\{24\}\)\)\?\$"[\s\S]*proxy_read_timeout 25s;/);
});
