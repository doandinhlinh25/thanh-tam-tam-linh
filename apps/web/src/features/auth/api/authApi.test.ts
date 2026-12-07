import { describe, it, expect, vi } from "vitest";
import { createAuthApi } from "./authApi";
import { account, signedIn, challenge } from "../../../test/authFixtures";
const setup = (body: unknown, status = 200, headers?: HeadersInit) => {
  const fetcher = vi.fn().mockImplementation(async () => new Response(JSON.stringify(body), { status, headers }));
  return { api: createAuthApi({ baseUrl: "https://gateway.example.test", fetcher }), fetcher };
};
const input = { email: account.email, password: "x", rememberPassword: false };
describe("Auth operation boundary", () => {
  it("distinguishes session and challenge and sends exact login input", async () => {
    const { api, fetcher } = setup(signedIn);
    expect(await api.login(input)).toEqual({ kind: "session", csrfToken: signedIn.csrfToken });
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual(input);
    expect(await setup(challenge, 202).api.login(input)).toMatchObject({ kind: "mfa", expiresIn: 300 });
  });
  it.each([[{},200],[signedIn,202],[challenge,200],[signedIn,201],[{ code: "success", account: { ...account, mfaEnabled: undefined } },200]])("rejects malformed/unexpected success %j %i", async (body,status) => {
    const { api } = setup(body,status);
    await expect(body && "account" in body ? api.getMe() : api.login(input)).rejects.toMatchObject({ kind: "invalid-response" });
  });
  it.each([401,403,429,503])("preserves decoded Auth failure at %i", async (status) => {
    await expect(setup({ code: "error", message: "private detail", reasonCode: "TEST_REASON" },status,{ "Retry-After": "12" }).api.getMe()).rejects.toMatchObject({ kind: "api", status, reasonCode: "TEST_REASON", retryAfter: 12 });
  });
  it("copies only account DTO fields and reads source-derived csrf", async () => {
    expect(await setup({ code: "success", account: { ...account, courseIds: ["forged"] } }).api.getMe()).toEqual(account);
    expect(await setup({ code: "success", csrfToken: "csrf" }).api.getCsrf()).toBe("csrf");
  });
  it("sends only one factor and logout csrf header", async () => {
    const { api, fetcher } = setup(signedIn);
    await api.completeMfaLogin(challenge.data.challengeToken, { otp: "012345" });
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ challengeToken: challenge.data.challengeToken, otp: "012345" });
    await api.logout("csrf");
    expect(fetcher.mock.calls[1][1].headers).toEqual({ "X-CSRF-Token": "csrf" });
  });
  it("does not call malformed proxy output an anonymous Auth error", async () => {
    await expect(setup({ successful: false },401).api.getMe()).rejects.toMatchObject({ kind: "http", status: 401 });
  });
});

it("rejects array-shaped platformRole instead of coercing it into a valid profile", async () => {
  const { api } = setup({ code: "success", account: { ...account, platformRole: ["user"] } });
  await expect(api.getMe()).rejects.toMatchObject({ kind: "invalid-response", status: 200 });
});

it.each([undefined, "0", "garbage", "-1", "9999999999999999999999"])("does not invent retry duration for Retry-After %s", async delay => {
  const headers = delay === undefined ? undefined : { "Retry-After": delay };
  await expect(setup({ code: "error", message: "Rate limited" }, 429, headers).api.getMe()).rejects.toMatchObject({ status: 429, retryAfter: undefined });
});
