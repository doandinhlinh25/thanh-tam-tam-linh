import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:https";
import { once } from "node:events";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { command, profile, temporaryDirectory } from "./helpers.mjs";

test("smoke accepts only gateway no-route rejections, never upstream fallback 404s", async t => {
  const directory = await temporaryDirectory(t);
  const keyFile = join(directory, "key.pem");
  const certFile = join(directory, "ca.pem");
  const generated = await command("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
    "-keyout", keyFile, "-out", certFile, "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1"]);
  assert.equal(generated.code, 0);
  let mode;
  const rejected = [];
  const server = createServer({ key: await readFile(keyFile), cert: await readFile(certFile) }, (req, res) => {
    const origin = req.headers.origin;
    req.resume();
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    if (req.url === "/healthz") return res.end("ok\n");
    if (req.url === "/login") {
      res.setHeader("Content-Type", "text/html");
      return res.end('<div id="root"></div>');
    }
    if (["/api/v1/auth/me", "/api/v1/auth/csrf"].includes(req.url) && req.method === "GET") {
      res.statusCode = 401;
      return res.end(JSON.stringify({ code: "error" }));
    }
    if (req.url === "/api/v1/auth/register" && req.method === "POST") {
      res.statusCode = 403;
      return res.end(JSON.stringify({ reasonCode: "REGISTRATION_DISABLED" }));
    }
    if (req.url === "/api/v1/auth/login" && req.method === "OPTIONS") {
      res.statusCode = 204;
      return res.end();
    }
    rejected.push(`${req.method} ${req.url}`);
    res.statusCode = 404;
    if (mode === "upstream-latency") res.setHeader("X-Kong-Upstream-Latency", "0");
    res.end(JSON.stringify({ message: mode === "backend-fallback" ? "Not Found" : "no Route matched with those values" }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); return new Promise(done => server.close(done)); });
  const port = server.address().port;
  const env = { LOCAL_AUTH_DATA: directory, WEB_PORT: String(port), AUTH_ORIGIN: `https://localhost:${port}` };
  const code = `import { smoke } from ${JSON.stringify(join(profile, "smoke.mjs"))}; await smoke(${JSON.stringify(env)});`;
  for (mode of ["gateway-no-route", "backend-fallback", "upstream-latency"]) {
    rejected.length = 0;
    const result = await command(process.execPath, ["--input-type=module", "-e", code]);
    if (mode === "gateway-no-route") {
      assert.equal(result.code, 0, result.output);
      assert.equal(rejected.length, 8);
    } else {
      assert.notEqual(result.code, 0, `${mode} must not satisfy gateway route isolation`);
      assert.match(result.output, /Smoke failed: GET \/api\/v1\/auth\/login has no public Kong route/);
      assert.equal(rejected.length, 1, "Smoke must stop at the first routed forbidden operation");
    }
  }
  const results = await Promise.all((await readdir(directory)).filter(file => file.startsWith("smoke-")).map(async file =>
    JSON.parse(await readFile(join(directory, file), "utf8"))));
  assert.deepEqual(results.map(item => item.result).sort(), ["FAIL", "FAIL", "PASS"]);
});
