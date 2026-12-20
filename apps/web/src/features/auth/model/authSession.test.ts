import { describe, expect, it, vi } from "vitest";
import { AuthSession } from "./authSession";
import { AuthError } from "../api/authApi";
import type { AuthApi } from "../api/authApi.types";
import { account } from "../../../test/authFixtures";
const anonymous = () => new AuthError("no session", "api", 401);
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
function setup() {
  const api = { register: vi.fn(), getMe: vi.fn().mockRejectedValue(anonymous()), getCsrf: vi.fn().mockResolvedValue("csrf"), login: vi.fn().mockResolvedValue({ kind: "session", csrfToken: "csrf" }), completeMfaLogin: vi.fn().mockResolvedValue({ csrfToken: "csrf" }), logout: vi.fn().mockResolvedValue(undefined) } satisfies AuthApi;
  const clear = vi.fn(); const session = new AuthSession(api,true,clear);
  session.start(); return { api, clear, session };
}
describe("server session lifecycle", () => {
  it("restricts writes to the verified account and keeps CSRF out of snapshots", async () => {
    const { session, api } = setup(); await flush();
    const write = vi.fn(async (_csrf: string) => "saved");
    await expect(session.withCsrf(account.id, write)).rejects.toMatchObject({ status: 401 });
    api.getMe.mockResolvedValue(account); await session.refresh();
    await expect(session.withCsrf("other", write)).rejects.toMatchObject({ status: 401 });
    expect(session.getSnapshot()).not.toHaveProperty("csrf");
    await expect(session.withCsrf(account.id, write)).resolves.toBe("saved");
    expect(write).toHaveBeenCalledWith("csrf");
    session.dispose();
    await expect(session.withCsrf(account.id, write)).rejects.toMatchObject({ status: 401 });
    expect(write).toHaveBeenCalledTimes(1);
  });
  it("does not bootstrap disabled auth", () => {
    const api = setup().api; api.getMe.mockClear();
    const disabled = new AuthSession(api,false); disabled.start();
    expect(disabled.getSnapshot().phase).toBe("unavailable"); expect(api.getMe).not.toHaveBeenCalled();
  });
  it("requires account and csrf and treats errors distinctly from anonymous", async () => {
    const { api, session } = setup(); await flush();
    expect(session.getSnapshot().phase).toBe("anonymous");
    api.getMe.mockResolvedValue(account); api.getCsrf.mockRejectedValue(new Error("offline"));
    await session.refresh(); expect(session.getSnapshot()).toMatchObject({ phase: "error" }); expect(session.getSnapshot().account).toBeUndefined();
    api.getCsrf.mockResolvedValue("csrf"); await session.refresh();
    expect(session.getSnapshot()).toMatchObject({ phase: "authenticated", account });
  });
  it("locks double login, reconciles a lost POST response without replay", async () => {
    const { api, session } = setup(); await flush();
    api.getMe.mockResolvedValue(account);
    let reject!: (e: Error) => void;
    api.login.mockImplementation(() => new Promise((_resolve,r) => { reject=r; }));
    const input = { email: account.email, password: "x", rememberPassword: false };
    const pending = session.login(input); void session.login(input);
    expect(api.login).toHaveBeenCalledTimes(1); reject(new Error("lost response")); await pending;
    expect(session.getSnapshot()).toMatchObject({ phase: "authenticated", account });
    expect(api.login).toHaveBeenCalledTimes(1);
  });
  it("does not accept a different identity after login", async () => {
    const { api, session } = setup(); await flush(); api.getMe.mockResolvedValue({ ...account, email: "other@example.test" });
    await session.login({ email: account.email, password: "x", rememberPassword: false });
    expect(session.getSnapshot().phase).toBe("error"); expect(session.getSnapshot().account).toBeUndefined();
  });
  it("keeps MFA unauthenticated and never replays recovery on uncertain completion", async () => {
    const { api, session } = setup(); await flush();
    api.login.mockResolvedValue({ kind: "mfa", challengeToken: "c".repeat(43), expiresIn: 300 });
    await session.login({ email: account.email, password: "x", rememberPassword: true });
    expect(session.getSnapshot()).toMatchObject({ phase: "mfa" }); expect(session.getSnapshot().account).toBeUndefined();
    api.completeMfaLogin.mockRejectedValue(new Error("body lost")); api.getMe.mockResolvedValue(account);
    await session.completeFactor({ recoveryCode: "r".repeat(22) });
    expect(api.completeMfaLogin).toHaveBeenCalledTimes(1); expect(session.getSnapshot().phase).toBe("authenticated");
  });
  it("401 login is a form rejection, not a retry/bootstrap loop", async () => {
    const { api, session } = setup(); await flush(); api.login.mockRejectedValue(anonymous());
    await session.login({ email: account.email,password:"x",rememberPassword:false });
    expect(session.getSnapshot()).toMatchObject({ phase: "anonymous", message: expect.any(String) }); expect(api.getMe).toHaveBeenCalledTimes(1);
  });
  it("logout errors mask old account and reconcile; explicit retry clears state", async () => {
    const { api, session, clear } = setup(); await flush(); api.getMe.mockResolvedValue(account); await session.refresh();
    api.logout.mockRejectedValueOnce(new Error("offline")); await session.logout();
    expect(session.getSnapshot()).toMatchObject({ phase: "authenticated", message: expect.stringContaining("Chưa đăng xuất") });
    await session.logout(); expect(session.getSnapshot()).toEqual({ phase: "anonymous" });
    expect(api.logout).toHaveBeenCalledWith("csrf"); expect(clear).toHaveBeenCalled();
  });
  it("ignores stale reads after unmount and a new lifecycle", async () => {
    const { api,session }=setup(); await flush();
    let resolve!: (a: typeof account) => void;
    api.getMe.mockImplementationOnce(() => new Promise(r => { resolve=r; }));
    const pending=session.refresh(); session.dispose(); session.start(); await flush(); resolve(account); await pending;
    expect(session.getSnapshot().phase).toBe("anonymous"); expect(session.getSnapshot().account).toBeUndefined();
  });
});

it("clears expired MFA challenge without sending a factor", async () => {
  vi.useFakeTimers();
  try {
    const {api,session}=setup(); await flush();
    api.login.mockResolvedValue({kind:"mfa",challengeToken:"c".repeat(43),expiresIn:300});
    await session.login({email:account.email,password:"x",rememberPassword:false});
    vi.advanceTimersByTime(300001); session.expireChallenge();
    expect(session.getSnapshot().phase).toBe("anonymous"); expect(session.getSnapshot().challenge).toBeUndefined();
    await session.completeFactor({otp:"012345"}); expect(api.completeMfaLogin).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});
it.each([403,429,500,503])("session read %i keeps error state and masks old account", async status=>{
  const {api,session}=setup(); await flush(); api.getMe.mockResolvedValue(account); await session.refresh();
  api.getMe.mockRejectedValue(new AuthError("safe error","api",status)); await session.refresh();
  expect(session.getSnapshot().phase).toBe("error"); expect(session.getSnapshot().account).toBeUndefined();
});
it("does not turn malformed HTTP401 into an anonymous session", async()=>{
  const {api,session}=setup(); await flush(); api.getMe.mockRejectedValue(new AuthError("proxy","http",401));
  await session.refresh(); expect(session.getSnapshot().phase).toBe("error");
});
it("rate-limited login waits for the supplied delay without replay", async()=>{
  const {api,session}=setup(); await flush(); api.login.mockRejectedValue(new AuthError("rate","api",429,undefined,10));
  const input={email:account.email,password:"x",rememberPassword:false};
  await session.login(input); await session.login(input);
  expect(api.login).toHaveBeenCalledTimes(1); expect(session.getSnapshot().retryAt).toBeGreaterThan(Date.now());
});

it.each([403,500])("logout %i never reports success or replays a mutation", async status => {
  const {api, session} = setup(); await flush(); api.getMe.mockResolvedValue(account); await session.refresh();
  api.logout.mockRejectedValue(new AuthError("synthetic denied", "api", status));
  await session.logout();
  expect(api.logout).toHaveBeenCalledTimes(1);
  expect(session.getSnapshot()).toMatchObject({ phase: "authenticated", account, message: expect.any(String) });
});

it("failed MFA keeps challenge until explicit retry or expiry without account exposure", async () => {
  const {api, session} = setup(); await flush();
  api.login.mockResolvedValue({kind:"mfa",challengeToken:"c".repeat(43),expiresIn:300});
  await session.login({email:account.email,password:"x",rememberPassword:false});
  api.completeMfaLogin.mockRejectedValue(new AuthError("bad factor", "api", 401, "MFA_CHALLENGE_INVALID"));
  await session.completeFactor({otp:"012345"});
  expect(session.getSnapshot().phase).toBe("mfa"); expect(session.getSnapshot().account).toBeUndefined();
  expect(api.getMe).toHaveBeenCalledTimes(1); expect(api.completeMfaLogin).toHaveBeenCalledTimes(1);
});

it.each(["getMe", "getCsrf"] as const)("honors Retry-After for %s at the refresh/revalidation boundary", async operation => {
  vi.useFakeTimers();
  const { api, session } = setup();
  try {
    await flush(); api.getMe.mockResolvedValue(account);
    api[operation].mockRejectedValueOnce(new AuthError("rate", "api", 429, undefined, 60));
    await session.refresh();
    expect(session.getSnapshot()).toMatchObject({ phase: "error", retryAt: Date.now() + 60_000 });
    const reads = api.getMe.mock.calls.length;
    await session.refresh(); session.revalidate(); await flush();
    expect(api.getMe).toHaveBeenCalledTimes(reads);
    vi.advanceTimersByTime(59_999); await session.refresh();
    expect(api.getMe).toHaveBeenCalledTimes(reads);
    vi.advanceTimersByTime(1); await flush();
    expect(api.getMe).toHaveBeenCalledTimes(reads);
    await session.refresh();
    expect(api.getMe).toHaveBeenCalledTimes(reads + 1);
    expect(session.getSnapshot()).toMatchObject({ phase: "authenticated", account });
    expect(session.getSnapshot().retryAt).toBeUndefined();
  } finally { session.dispose(); vi.useRealTimers(); }
});

it("retains the logout deadline across safe reconciliation and visibility refresh", async () => {
  vi.useFakeTimers();
  const { api, session } = setup();
  try {
    await flush(); api.getMe.mockResolvedValue(account); await session.refresh();
    api.logout.mockRejectedValueOnce(new AuthError("rate", "api", 429, undefined, 60));
    const deadline = Date.now() + 60_000;
    await session.logout();
    expect(session.getSnapshot()).toMatchObject({ phase: "authenticated", account, retryAt: deadline });
    const reads = api.getMe.mock.calls.length;
    await session.logout(); session.revalidate(); await flush();
    expect(api.logout).toHaveBeenCalledTimes(1);
    expect(api.getMe).toHaveBeenCalledTimes(reads + 1);
    expect(session.getSnapshot().retryAt).toBe(deadline);
    vi.advanceTimersByTime(59_999); await session.logout();
    expect(api.logout).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1); await flush();
    expect(api.logout).toHaveBeenCalledTimes(1);
    await session.logout();
    expect(api.logout).toHaveBeenCalledTimes(2);
    expect(session.getSnapshot()).toEqual({ phase: "anonymous" });
  } finally { session.dispose(); vi.useRealTimers(); }
});

it("keeps read and logout cooldowns separate when reconciliation is also rate limited", async () => {
  vi.useFakeTimers();
  const { api, session } = setup();
  try {
    await flush(); api.getMe.mockResolvedValue(account); await session.refresh();
    api.logout.mockRejectedValueOnce(new AuthError("logout rate", "api", 429, undefined, 60));
    api.getMe.mockRejectedValueOnce(new AuthError("read rate", "api", 429, undefined, 10));
    const logoutDeadline = Date.now() + 60_000;
    await session.logout();
    expect(session.getSnapshot()).toMatchObject({ phase: "error", retryAt: Date.now() + 10_000 });
    const reads = api.getMe.mock.calls.length;
    await session.refresh(); expect(api.getMe).toHaveBeenCalledTimes(reads);
    vi.advanceTimersByTime(10_000); await session.refresh();
    expect(session.getSnapshot()).toMatchObject({ phase: "authenticated", account, retryAt: logoutDeadline });
    await session.logout(); expect(api.logout).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(50_000); await session.logout();
    expect(api.logout).toHaveBeenCalledTimes(2);
  } finally { session.dispose(); vi.useRealTimers(); }
});

it.each(["read", "logout"])("does not invent a cooldown for %s429 without a valid delay", async operation => {
  const { api, session } = setup();
  try {
    await flush(); api.getMe.mockResolvedValue(account); await session.refresh();
    const error = new AuthError("rate without delay", "api", 429);
    if (operation === "read") {
      api.getMe.mockRejectedValueOnce(error); await session.refresh();
      expect(session.getSnapshot().retryAt).toBeUndefined();
      await session.refresh(); expect(session.getSnapshot().phase).toBe("authenticated");
    } else {
      api.logout.mockRejectedValueOnce(error); await session.logout();
      expect(session.getSnapshot().retryAt).toBeUndefined();
      await session.logout(); expect(api.logout).toHaveBeenCalledTimes(2);
    }
  } finally { session.dispose(); }
});

it("scopes private CSRF writes to the currently authenticated account", async () => {
  const { api, session } = setup();
  try {
    await flush();
    await expect(session.withCsrf(account.id, async () => "denied")).rejects.toMatchObject({ kind: "api", status: 401, errorCode: "SESSION_INVALID" });
    api.getMe.mockResolvedValue(account);
    await session.refresh();
    const seen = await session.withCsrf(account.id, async csrf => csrf);
    expect(seen).toBe("csrf");
    await expect(session.withCsrf("other-user", async () => "denied")).rejects.toMatchObject({ kind: "api", status: 401, errorCode: "SESSION_INVALID" });
  } finally { session.dispose(); }
});
