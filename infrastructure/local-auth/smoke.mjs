import { request } from "node:https";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadRuntime } from "./local-auth.mjs";

/** Exercise only anonymous/gated public operations; never retain response bodies. */
export async function smoke(env) {
  const ca = await readFile(join(env.LOCAL_AUTH_DATA, "ca.pem"));
  const probe = (path, method = "GET", body) => new Promise((done, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = request({
      hostname: "127.0.0.1", servername: "localhost", port: Number(env.WEB_PORT),
      path, method, ca, rejectUnauthorized: true, signal: AbortSignal.timeout(20000),
      headers: {
        Host: new URL(env.AUTH_ORIGIN).host, Origin: env.AUTH_ORIGIN,
        ...(data ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } : {})
      }
    }, response => {
      let size = 0;
      const chunks = [];
      response.on("data", chunk => {
        size += chunk.length;
        if (size > 131072) response.destroy(new Error("Smoke response exceeded its size limit"));
        else chunks.push(chunk);
      });
      response.on("error", () => reject(new Error(`Smoke response failed for ${method} ${path}`)));
      response.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let json;
        if (response.headers["content-type"]?.includes("application/json")) {
          try { json = JSON.parse(text); } catch { /* The operation assertion rejects a malformed response. */ }
        }
        done({ status: response.statusCode, headers: response.headers, text, json });
      });
    });
    req.setTimeout(20000, () => req.destroy());
    req.on("error", () => reject(new Error(`CA-verified request failed for ${method} ${path}`)));
    req.end(data);
  });

  const results = [];
  let result = "FAIL";
  const verify = (name, condition) => {
    results.push({ name, result: condition ? "PASS" : "FAIL" });
    if (!condition) throw new Error(`Smoke failed: ${name}`);
    console.log(`PASS ${name}`);
  };
  const noCookie = result => result.headers["set-cookie"] === undefined;
  try {
    const health = await probe("/healthz");
    verify("CA-verified HTTPS edge health", health.status === 200 && health.text.trim() === "ok");
    const page = await probe("/login");
    verify("built FE login entry is served", page.status === 200 && page.headers["content-type"]?.includes("text/html") && page.text.includes('id="root"'));
    for (const operation of ["me", "csrf"]) {
      const result = await probe(`/api/v1/auth/${operation}`);
      verify(`anonymous ${operation} is 401 without a cookie`, result.status === 401 && result.json?.code === "error" && noCookie(result));
      verify(`allowed Origin preserved for ${operation}`, result.headers["access-control-allow-origin"] === env.AUTH_ORIGIN && result.headers["access-control-allow-credentials"] === "true");
    }
    const registration = await probe("/api/v1/auth/register", "POST", {
      fullName: "Local gate probe", email: "gate-probe@local.example.com", password: "Local-gate-probe-123!"
    });
    verify("registration remains 403 REGISTRATION_DISABLED without a cookie",
      registration.status === 403 && registration.json?.reasonCode === "REGISTRATION_DISABLED" && noCookie(registration));
    const preflight = await probe("/api/v1/auth/login", "OPTIONS");
    verify("Auth preflight is routed", preflight.status === 204 && preflight.headers["access-control-allow-origin"] === env.AUTH_ORIGIN);
    for (const [method, path] of [
      ["GET", "/api/v1/auth/login"], ["DELETE", "/api/v1/auth/me"], ["POST", "/api/v1/auth/me"],
      ["GET", "/api/v1/auth/me/extra"], ["GET", "/api/v1/auth/sessions"],
      ["POST", "/api/v1/auth/login/extra"], ["POST", "/api/internal/sessions/introspect"],
      ["POST", "/api/admin/account/login"]
    ]) {
      const result = await probe(path, method);
      verify(`${method} ${path} has no public Kong route`, result.status === 404 &&
        result.json?.message === "no Route matched with those values" &&
        result.headers["x-kong-upstream-latency"] === undefined && noCookie(result));
    }
    result = "PASS";
    console.log("PR A smoke passed; live login/signup/MFA journeys remain PR B/C.");
  } finally {
    await writeFile(join(env.LOCAL_AUTH_DATA, `smoke-${Date.now()}.json`), JSON.stringify({
      checkedAt: new Date().toISOString(), scope: "PR A anonymous and registration gate", result, results
    }, null, 2) + "\n", { mode: 0o600 });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  loadRuntime().then(smoke).catch(error => { console.error(error.message); process.exitCode = 1; });
