import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { request as httpRequest, createServer } from "node:http";
import { createRequire } from "node:module";
import mongoose from "mongoose";
import YAML from "yaml";
import { decodeGatewayTestResponse, MAX_GATEWAY_TEST_RESPONSE_BYTES } from "./gateway-auth-response.mjs";

// No production hook: this module runs only in the dedicated Docker fixture.
assert.equal(process.env.GATEWAY_TEST_NODE, "1", "Fixture runner only");
const mode = process.argv[2];
const origin = "https://kong:8443";
const password = process.env.GATEWAY_TEST_PASSWORD;
const email = "gateway@example.com";
const payload = (target = email) => ({ fullName: "Gateway User", email: target, password, confirmPassword: password });

/** TLS CA is explicit; do not disable certificate verification. Cookie is scoped to gateway origin. */
function send(method, path, body, session = {}, extra = {}, base = origin, responseOptions = {}) {
  const url = new URL(path, base);
  const encoded = body === undefined ? undefined : JSON.stringify(body);
  const headers = { Origin: origin, ...extra };
  if (encoded !== undefined) headers["Content-Type"] = "application/json";
  if (session.cookie && url.origin === origin && url.protocol === "https:") headers.Cookie = session.cookie;
  if (session.csrfToken) headers["X-CSRF-Token"] = session.csrfToken;
  return new Promise((resolve, reject) => {
    const transport = url.protocol === "https:" ? httpsRequest : httpRequest;
    const req = transport(url, {
      method, headers, ...(url.protocol === "https:" ? { ca: readFileSync("/run/ca.pem") } : {}),
      signal: AbortSignal.timeout(25000)
    }, (res) => {
      let data = "";
      let bytes = 0;
      res.on("data", (chunk) => {
        bytes += chunk.length;
        if (bytes > MAX_GATEWAY_TEST_RESPONSE_BYTES) {
          reject(new Error("Gateway fixture response exceeds size limit"));
          res.destroy(); req.destroy();
          return;
        }
        data += chunk;
      });
      res.on("error", () => reject(new Error("Gateway fixture response interrupted")));
      res.on("end", () => {
        let decoded;
        try { decoded = decodeGatewayTestResponse(data, res.statusCode, responseOptions); }
        catch (error) { reject(error); return; }
        const result = decoded.body;
        const cookies = res.headers["set-cookie"] || [];
        resolve({ status: res.statusCode, ...decoded, headers: res.headers, cookies,
          cookie: cookies[0]?.split(";")[0], csrfToken: result?.csrfToken });
      });
    });
    req.on("error", () => reject(new Error("Gateway TLS/connection request failed")));
    req.end(encoded);
  });
}

async function waitGateway() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try { if ((await send("GET", "/api/v1/auth/me")).status === 401) return; } catch {}
    await new Promise((done) => setTimeout(done, 300));
  }
  throw new Error("Kong/Auth never became ready through HTTPS");
}

async function login(extra = {}) {
  const result = await send("POST", "/api/v1/auth/login", { email, password }, {}, extra);
  assert.equal(result.status, 200, "Password login must succeed through Kong");
  assert.ok(result.cookie && result.csrfToken, "Cookie and CSRF required");
  return result;
}

async function main() {
  if (mode === "fault-server") {
    let count = 0;
    createServer((req, res) => {
      if (req.url.startsWith('/upload-fault/')) {
        req.resume();
        if (req.url.endsWith('/timeout')) return;
        res.setHeader('Content-Type', 'application/json');
        if (req.url.endsWith('/deny')) return res.end(JSON.stringify({ result: { allow: false } }));
        if (req.url.endsWith('/undefined')) return res.end('{}');
        if (req.url.endsWith('/mismatch')) return res.end(JSON.stringify({ code: 'success', data: {
          requestId: '0'.repeat(32), subjectId: '1'.repeat(24), tenantId: '2'.repeat(24),
          courseId: '3'.repeat(24), action: 'document:upload', sessionVerified: true,
          permissionGranted: true, csrfVerified: true
        } }));
        return res.end('not-json');
      }
      if (req.url === "/stats") { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ count })); }
      else { count += 1; req.resume(); } // Intentionally stall, never log or persist payloads.
    }).listen(8080, "0.0.0.0");
    return;
  }
  if (mode === "client2") {
    await login();
    console.log("PASS client2: independent network IP is not limited by client1");
    return;
  }
  if (mode === "upload-direct") {
    await assert.rejects(fetch('http://document-service:8080/api/v1/courses/0123456789abcdef01234567/documents', {
      method: 'POST', signal: AbortSignal.timeout(3000)
    }), 'An edge-only client must not reach Document directly');
    console.log('PASS upload-direct: Document is private to its network');
    return;
  }
  if (mode === "mongo-down") {
    const failed = await send("POST", "/api/v1/auth/login", { email, password });
    assert.ok([500, 502, 503, 504].includes(failed.status), "Mongo outage must remain a dependency 5xx");
    console.log("PASS mongo-down: no false session-invalid response");
    return;
  }
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  const db = mongoose.connection.db;
  await db.collection("rate_limits").deleteMany({});
  await waitGateway();
  if (mode === "gate") {
    const closed = await send("POST", "/api/v1/auth/register", payload());
    assert.equal(closed.status, 403);
    assert.equal(closed.body.reasonCode, "REGISTRATION_DISABLED");
    assert.equal(await db.collection("accounts-admin").countDocuments({ email }), 0);
  } else if (mode === "functional") {
    const created = await send("POST", "/api/v1/auth/register", payload());
    assert.equal(created.status, 201);
    assert.equal(created.cookies.length, 0);
    assert.equal(created.body.account.emailVerifiedAt, null);
    assert.equal(created.body.account.platformRole, "user");
    assert.equal((await send("POST", "/api/v1/auth/register", payload())).status, 409);
    assert.equal((await send("POST", "/api/v1/auth/register", { ...payload(), role: "admin" })).status, 400);
    assert.equal((await send("POST", "/api/v1/auth/register", payload("blocked@example.com"), {}, { Origin: "https://wrong.example.com" })).status, 403);
    assert.equal((await send("POST", "/api/v1/auth/login", { email, password: "wrong" })).status, 401);
    const session = await login({ "X-Forwarded-For": "198.51.100.66", "X-Real-IP": "198.51.100.67", "X-Forwarded-Proto": "http", "X-User-Id": "spoofed" });
    assert.ok([/HttpOnly/i, /Secure/i, /SameSite=Strict/i, /Path=\//].every((pattern) => pattern.test(session.cookies[0])), "Cookie security attributes must survive Kong");
    assert.equal(session.headers["access-control-allow-origin"], origin);
    assert.equal(session.headers["access-control-allow-credentials"], "true");
    assert.equal(session.headers["cache-control"], "no-store");
    const me = await send("GET", "/api/v1/auth/me", undefined, session);
    assert.equal(me.status, 200);
    assert.equal(me.body.account.id, created.body.account.id);
    assert.equal((await send("HEAD", "/api/v1/auth/me", undefined, session)).status, 200);
    assert.equal((await send("GET", "/api/v1/auth/csrf", undefined, session)).status, 200);
    const preflight = await send("OPTIONS", "/api/v1/auth/logout", undefined, {}, { "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type,x-csrf-token" });
    assert.ok([200, 204].includes(preflight.status));
    assert.equal(preflight.headers["access-control-allow-origin"], origin);
    assert.equal(preflight.headers["access-control-allow-credentials"], "true");
    const badPreflight = await send("OPTIONS", "/api/v1/auth/login", undefined, {}, { Origin: "https://wrong.example.com", "Access-Control-Request-Method": "POST" });
    assert.equal(badPreflight.headers["access-control-allow-origin"], undefined);
    for (const path of ["/internal/auth/introspect", "/admin/account/login", "/admin/account-admin/create", "/prefix/api/v1/auth/login", "/prefix/api/v1/auth/me", "/api/v1/auth/login/extra", "/api/v1/auth/login/", "/api/v1/authx/login", "/api/v1/auth/logout-all", "/health/ready", "/api/v1/auth/%2e%2e/%2e%2e/internal/auth/introspect"]) {
      assert.equal((await send("POST", path, {})).status, 404, "Unlisted path must not reach Auth");
    }
    assert.equal((await send("GET", "/api/v1/auth/login")).status, 404);
    const forgot = await send("POST", "/api/v1/auth/password/forgot", { email: "nobody-gateway@example.com" });
    assert.equal(forgot.status, 200, "Public forgot-password route reaches Auth with a generic answer");
    assert.equal((await send("POST", "/api/v1/auth/password/reset", { token: "A".repeat(43), password: "SyntheticPassword2026!", confirmPassword: "SyntheticPassword2026!" })).status, 400);
    for (const path of ["/api/v1/auth/password", "/api/v1/auth/password/change", "/api/v1/auth/change-password", "/api/v1/auth/password/forgot/x"])
      assert.equal((await send("POST", path, {})).status, 404, "Neighbouring account route must not reach Auth");
    assert.equal((await send("GET", "/api/v1/auth/password/forgot")).status, 404);
    await db.collection("rate_limits").deleteMany({});
    assert.ok([301, 426].includes((await send("GET", "/api/v1/auth/me", undefined, {}, {}, "http://kong:8000")).status), "Auth requires HTTPS");
    assert.equal((await send("POST", "/api/v1/auth/logout", {}, { cookie: session.cookie })).status, 403);
    assert.equal((await send("POST", "/api/v1/auth/logout", {}, { cookie: session.cookie, csrfToken: "wrong" })).status, 403);
    assert.equal((await send("POST", "/api/v1/auth/logout", {}, session, { Origin: "https://wrong.example.com" })).status, 403);
    const logout = await send("POST", "/api/v1/auth/logout", {}, session);
    assert.equal(logout.status, 200);
    assert.ok(logout.cookies[0]?.startsWith("tokenAdmin=;"), "Logout must clear same cookie");
    assert.equal((await send("GET", "/api/v1/auth/me", undefined, session)).status, 401);
    assert.equal((await send("POST", "/api/v1/auth/logout", {})).status, 200);
    assert.equal((await send("POST", "/api/v1/auth/logout", {}, { cookie: "tokenAdmin=invalid" })).status, 200);
    assert.equal((await send("GET", "/api/tenants/probe")).status, 403, "Business OPA default denial remains");
    await db.collection("rate_limits").deleteMany({});
    const registeredMfa = await send("POST", "/api/v1/auth/register", payload("mfa-gateway@example.com"));
    assert.equal(registeredMfa.status, 201);
    const require = createRequire(import.meta.url);
    const { encryptMfaSecret } = require("../services/auth-service/dist/helpers/mfa-crypto.helper.js");
    const OTPAuth = createRequire(new URL("../services/auth-service/package.json", import.meta.url))("otpauth");
    const secret = new OTPAuth.Secret({ size: 20 });
    const userId = registeredMfa.body.account.id;
    await db.collection("auth_security").updateOne({ userId: new mongoose.Types.ObjectId(userId) }, { $set: {
      userId: new mongoose.Types.ObjectId(userId), version: 0, revision: 0, mfaEnabled: true,
      encryptedSecret: encryptMfaSecret(secret.base32, userId, "active"), lastAcceptedStep: -1, recoveryHashes: []
    } }, { upsert: true });
    const challenge = await send("POST", "/api/v1/auth/login", { email: "mfa-gateway@example.com", password });
    assert.equal(challenge.status, 202);
    assert.equal(challenge.cookies.length, 0);
    assert.equal(challenge.body.csrfToken, undefined);
    const totp = new OTPAuth.TOTP({ secret, algorithm: "SHA1", digits: 6, period: 30 });
    const wrongOtp = totp.generate() === "000000" ? "111111" : "000000";
    const challengeToken = challenge.body.data.challengeToken;
    assert.equal((await send("POST", "/api/v1/auth/login/2fa", { challengeToken, otp: wrongOtp })).status, 401);
    const completed = await send("POST", "/api/v1/auth/login/2fa", { challengeToken, otp: totp.generate() });
    assert.equal(completed.status, 200);
    assert.equal((await send("GET", "/api/v1/auth/me", undefined, completed)).status, 200);
    assert.equal((await send("POST", "/api/v1/auth/logout", {}, completed)).status, 200);
  } else if (mode === "rate-client1") {
    await login();
    await db.collection("rate_limits").deleteMany({});
    for (let count = 0; count < 15; count += 1) {
      assert.equal((await send("POST", "/api/v1/auth/login", { email: "missing@example.com", password }, {}, { "X-Forwarded-For": "198.51.100." + count })).status, 401);
    }
    const limited = await send("POST", "/api/v1/auth/login", { email: "missing@example.com", password }, {}, { "X-Forwarded-For": "203.0.113.77" });
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers["retry-after"]) > 0);
  } else if (mode === "client-ips") {
    const account = await db.collection("accounts-admin").findOne({ email });
    const events = await db.collection("auth_audit_logs").find({ userId: account._id, outcome: "success" }).toArray();
    const ips = new Set(events.map((event) => event.ip.replace(/^::ffff:/, "")));
    assert.ok(ips.has(process.env.GATEWAY_TEST_CLIENT_IP));
    assert.ok(ips.has(process.env.GATEWAY_TEST_CLIENT2_IP));
    assert.equal(ips.has("198.51.100.66"), false);
    assert.equal(ips.has("198.51.100.67"), false);
  } else if (mode === "opa-down") {
    await login();
    assert.equal((await send("GET", "/api/tenants/probe")).status, 503);
  } else if (mode === "faults") {
    const original = YAML.parse(readFileSync("/run/production-kong.yml", "utf8"));
    const reload = async (config) => {
      const result = await fetch("http://kong:8001/config", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ config: YAML.stringify(config) }) });
      assert.ok(result.ok, "DB-less fixture reload must succeed");
      await new Promise((done) => setTimeout(done, 300));
    };
    try {
      const fault = structuredClone(original);
      const upstream = fault.services.find((item) => item.name === "auth-service");
      upstream.host = "fault";
      upstream.port = 65534;
      await reload(fault);
      const unavailable = await send("GET", "/api/v1/auth/me", undefined, {}, {}, origin,
        { nonJsonStatuses: [502, 503] });
      assert.ok([502, 503].includes(unavailable.status));
      assert.equal(unavailable.cookies.length, 0, "Upstream failure must not issue a session");
      assert.equal(unavailable.csrfToken, undefined);
      upstream.port = 8080;
      await reload(fault);
      const failed = await send("POST", "/api/v1/auth/register", payload("timeout@example.com"), {}, {}, origin,
        { nonJsonStatuses: [504] });
      assert.equal(failed.status, 504);
      assert.equal(failed.cookies.length, 0, "Timed-out registration must not issue a session");
      assert.equal(failed.csrfToken, undefined);
      const stats = await fetch("http://fault:8080/stats").then((result) => result.json());
      assert.equal(stats.count, 1, "Kong must not retry the mutation");
    } finally { await reload(original); }
  } else throw new Error("Unknown fixture phase");
  console.log("PASS " + mode);
}

main().catch((error) => {
  // Assertion messages are sufficient; never print actual values/cookies/challenge tokens.
  console.error("FAIL " + mode + ": " + error.message.split("\n")[0]);
  process.exitCode = 1;
}).finally(async () => { if (mode !== "fault-server") await mongoose.disconnect(); });
