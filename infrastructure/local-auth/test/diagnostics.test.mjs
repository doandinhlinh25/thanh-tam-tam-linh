import test from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:https";
import { once } from "node:events";
import { chmod, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { requestLogLine } from "../diagnostics.mjs";
import { cliFixture, command, docker, profile, temporaryDirectory } from "./helpers.mjs";

test("runtime export accepts only fixed HTTP counters, never request/error contents", () => {
  assert.equal(requestLogLine("web-1  | local_auth_http method=GET status=502 duration=0.001\n"), "local_auth_http method=GET status=502 duration=0.001\n");
  assert.equal(requestLogLine("local_auth_http method=POST status=403 duration=1.234"), "local_auth_http method=POST status=403 duration=1.234\n");
  for (const line of [
    'web-1 | connect() failed, request: "GET /api/v1/auth/me?token=synthetic-private HTTP/1.1"',
    'kong-1 | upstream failed, referrer: "https://localhost/?secret=synthetic-private"',
    '{"password":"synthetic-private","csrfToken":"synthetic-private"}',
    "local_auth_http method=GET status=502 duration=0.001 query=synthetic-private",
    "local_auth_http method=synthetic-private status=502 duration=0.001",
    "local_auth_http method=GET status=999 duration=0.001",
    "local_auth_http method=GET status=502 duration=0.001\nsynthetic-private"
  ]) assert.equal(requestLogLine(line), "");
});

test("CLI runtime evidence drops unstructured output even when it contains unknown secrets", async t => {
  const fixture = await cliFixture(t);
  const project = "thanh-tam-auth-local-1234abcd";
  const runtime = join(fixture.directory, ".test-data/local-auth");
  const data = join(runtime, project);
  await mkdir(data, { recursive: true, mode: 0o700 });
  const env = {
    LOCAL_AUTH_PROJECT: project, LOCAL_AUTH_DATA: data, AUTH_ORIGIN: "https://localhost:3043",
    WEB_PORT: "3043", KONG_INTERNAL_IP: "172.30.50.2", AUTH_TRUSTED_PROXY_CIDRS: "172.30.50.2/32"
  };
  await writeFile(join(runtime, "local.env"), Object.entries(env).map(([key, value]) => `${key}=${value}`).join("\n") + "\n");
  const bin = join(fixture.directory, "bin");
  await mkdir(bin);
  await writeFile(join(bin, "docker"), `#!/usr/bin/env node
if (process.argv.includes("logs")) {
 process.stdout.write('web-1 | request: "GET /api/v1/auth/me?token=unknown-private-marker HTTP/1.1"\\n');
 process.stderr.write('referrer: https://localhost/?secret=unknown-private-marker\\n');
 process.stdout.write('web-1 | local_auth_http method=GET status=502 duration=0.001\\n');
}
`, { mode: 0o700 });
  const result = await command(process.execPath, [fixture.script, "down"], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  assert.equal(result.code, 0);
  const evidence = (await readdir(data)).filter(file => file.startsWith("runtime-"));
  assert.equal(evidence.length, 1);
  const output = await readFile(join(data, evidence[0]), "utf8");
  assert.equal(output, "local_auth_http method=GET status=502 duration=0.001\n");
  assert(!result.output.includes("unknown-private-marker"));
});

const image = process.env.LOCAL_AUTH_TEST_WEB_IMAGE;
test("local web logs and exported evidence omit request data on connection/TLS errors", {
  skip: image ? false : "Set LOCAL_AUTH_TEST_WEB_IMAGE to the existing built FE image for Docker regression",
  timeout: 60000
}, async t => {
  const directory = await temporaryDirectory(t);
  const certFile = join(directory, "cert.pem");
  const keyFile = join(directory, "key.pem");
  const generated = await command("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
    "-keyout", keyFile, "-out", certFile, "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1"]);
  assert.equal(generated.code, 0);
  await chmod(keyFile, 0o644);
  const ca = await readFile(certFile);
  let received = 0;
  const upstream = createServer({ cert: ca, key: await readFile(keyFile) }, (_req, res) => { received += 1; res.end(); });
  upstream.listen(0, "0.0.0.0");
  await once(upstream, "listening");
  t.after(() => { upstream.closeAllConnections(); return new Promise(done => upstream.close(done)); });
  for (const mode of ["connection", "wrong-ca", "wrong-name"]) {
    const upstreamOrigin = mode === "connection" ? "https://127.0.0.1:9" : `https://host.docker.internal:${upstream.address().port}`;
    const id = await docker(["run", "--rm", "-d", "--memory", "96m", "--cpus", "1", "-p", "127.0.0.1::443",
      "--add-host", "host.docker.internal:host-gateway", "-e", `GATEWAY_UPSTREAM=${upstreamOrigin}`,
      "-e", `GATEWAY_TLS_SERVER_NAME=${mode === "wrong-name" ? "wrong.example.test" : "localhost"}`,
      "-e", `GATEWAY_TLS_CA_FILE=${mode === "wrong-ca" ? "/etc/ssl/certs/ca-certificates.crt" : "/run/tls/ca.pem"}`,
      "-v", `${join(profile, "web/default.conf.template")}:/etc/nginx/templates/default.conf.template:ro`,
      "-v", `${certFile}:/run/tls/cert.pem:ro`, "-v", `${certFile}:/run/tls/ca.pem:ro`, "-v", `${keyFile}:/run/tls/key.pem:ro`, image]);
    try {
      const port = Number((await docker(["port", id, "443/tcp"])).match(/:(\d+)$/)?.[1]);
      assert(port);
      const send = path => new Promise((done, reject) => {
        const req = request({ hostname: "127.0.0.1", servername: "localhost", port, path, ca,
          method: path === "/healthz" ? "GET" : "POST", signal: AbortSignal.timeout(3000),
          headers: { Referer: "https://localhost/?private=unknown-private-marker", Cookie: "diagnostic=unknown-private-marker", "X-CSRF-Token": "unknown-private-marker" }
        }, res => { res.resume(); res.on("end", () => done(res.statusCode)); });
        req.on("error", reject);
        req.end(path === "/healthz" ? undefined : "unknown-private-marker");
      });
      let ready = false;
      for (const deadline = Date.now() + 10000; Date.now() < deadline;) {
        try { ready = await send("/healthz") === 200; if (ready) break; } catch {}
        await new Promise(done => setTimeout(done, 50));
      }
      assert(ready);
      assert.equal(await send("/api/v1/auth/me?token=unknown-private-marker"), 502);
      const logs = await docker(["logs", id]);
      assert(!logs.includes("unknown-private-marker"), `${mode}: raw Docker logs must not retain request data`);
      assert(logs.includes("local_auth_http method=POST status=502"), "Safe HTTP failure status must remain observable");
      const exported = logs.split("\n").map(line => requestLogLine(line)).join("");
      assert(!exported.includes("unknown-private-marker"));
      assert(exported.includes("status=502"));
      assert.equal(received, 0, "TLS failure must not weaken upstream verification");
    } finally {
      await docker(["stop", "--time", "2", id]);
    }
  }
});
