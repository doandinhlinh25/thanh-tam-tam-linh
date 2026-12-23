import { act, screen, waitFor, fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Link, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { renderApp } from "../../../test/renderApp";
import { account, challenge, signedIn } from "../../../test/authFixtures";
import { AuthSessionProvider } from "../model/AuthSessionProvider";
import { createAuthApi } from "../api/authApi";
import { AuthError } from "../api/authApi";
import type { AuthApi } from "../api/authApi.types";
import { LoginPage } from "./LoginPage";
import { AccountPage } from "./AccountPage";
import { useQueryClient } from "@tanstack/react-query";
import App from "../../../app/App";
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
function setup(initial = "/login", mfa = false, initialSession = false) {
  let authenticated = initialSession;
  const fetcher = vi.fn(async (url: URL | RequestInfo, init?: RequestInit) => {
    const path = String(url);
    if (path.endsWith("/login")) return new Response(JSON.stringify(mfa ? challenge : (authenticated = true, signedIn)), { status: mfa ? 202 : 200 });
    if (path.endsWith("/login/2fa")) { authenticated = true; return new Response(JSON.stringify(signedIn)); }
    if (path.endsWith("/logout")) { authenticated = false; expect(init?.headers).toEqual({ "X-CSRF-Token": "synthetic-csrf" }); return new Response(JSON.stringify({code:"success",message:"OK"})); }
    if (!authenticated) return new Response(JSON.stringify({code:"error",message:"No session"}),{status:401});
    return new Response(JSON.stringify(path.endsWith("/me") ? {code:"success", account} : {code:"success",csrfToken:"synthetic-csrf"}));
  });
  const api=createAuthApi({baseUrl:"https://gateway.example.test",fetcher});
  const rendered=renderApp(<Routes><Route element={<AuthSessionProvider api={api} enabled><Outlet /></AuthSessionProvider>}><Route path="/login" element={<LoginPage />} /><Route path="/account" element={<AccountPage />} /></Route></Routes>,initial);
  return { ...rendered, fetcher, setAuthenticated: () => { authenticated=true; } };
}
it("real login shows server account, revalidates on visibility, logs out with csrf", async () => {
  const {user,fetcher}=setup();
  await user.type(await screen.findByLabelText("Email"),account.email); await user.type(screen.getByLabelText("Mật khẩu"),"x");
  await user.click(screen.getByRole("button",{name:"Đăng nhập"}));
  expect(await screen.findByText(account.fullName)).toBeVisible(); expect(screen.queryByText("Môn học của tôi")).not.toBeInTheDocument();
  const before=fetcher.mock.calls.length; fireEvent(document,new Event("visibilitychange"));
  await waitFor(() => expect(fetcher.mock.calls.length).toBeGreaterThan(before));
  await screen.findByText(account.email); await user.click(screen.getByRole("button",{name:"Đăng xuất"}));
  expect(await screen.findByLabelText("Mật khẩu")).toBeVisible(); expect(screen.queryByText(account.fullName)).not.toBeInTheDocument();
});
it("MFA holds no password and does not render account before factor success", async () => {
  const {user,fetcher}=setup("/login",true);
  await user.type(await screen.findByLabelText("Email"),account.email); await user.type(screen.getByLabelText("Mật khẩu"),"x"); await user.click(screen.getByRole("button",{name:"Đăng nhập"}));
  expect(await screen.findByLabelText("Mã xác thực")).toBeVisible(); expect(screen.queryByLabelText("Mật khẩu")).not.toBeInTheDocument(); expect(screen.queryByText(account.fullName)).not.toBeInTheDocument();
  await user.type(screen.getByLabelText("Mã xác thực"),"012345"); await user.click(screen.getByRole("button",{name:"Xác minh"}));
  expect(await screen.findByText(account.fullName)).toBeVisible();
  const factor=fetcher.mock.calls.find(([url]) => String(url).endsWith("/login/2fa")); expect(JSON.parse(String(factor?.[1]?.body))).toEqual({challengeToken:challenge.data.challengeToken,otp:"012345"});
});
it("restores account on mounting an account route using only safe reads", async () => {
  const {fetcher}=setup("/account", false, true);
  expect(await screen.findByText(account.email)).toBeVisible(); expect(fetcher.mock.calls.every(([,init]) => !init?.method || init.method === "GET")).toBe(true);
});
it("real default entry makes no Auth request and demo remains available", async () => {
  vi.stubEnv("VITE_REAL_AUTH_ENABLED","false"); const fetcher=vi.fn(); vi.stubGlobal("fetch",fetcher);
  const {user}=renderApp(<App />,"/login");
  expect(screen.getByRole("status")).toHaveTextContent("chưa khả dụng"); expect(screen.queryByRole("button",{name:/Sinh viên/})).not.toBeInTheDocument();
  await user.click(screen.getByRole("link",{name:"Xem bản demo"})); await user.click(screen.getByRole("button",{name:/Sinh viên/}));
  expect(await screen.findByText(/hôm nay bạn muốn học gì/)).toBeVisible(); expect(fetcher).not.toHaveBeenCalled();
});

it("real signup is unavailable by default and remains separate from demo", async () => {
  vi.stubEnv("VITE_REAL_AUTH_ENABLED", "false"); const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
  renderApp(<App />,"/signup");
  expect(await screen.findByRole("heading",{name:"Tạo tài khoản"})).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent("chưa khả dụng");
  expect(screen.queryByRole("form")).toBeNull(); expect(fetcher).not.toHaveBeenCalled();
});
it("query cache is disposed when crossing real/demo route families", async () => {
  function Probe() {
    const query=useQueryClient(); const {pathname}=useLocation();
    return <><p>{query.getQueryData<string>(["private"]) ?? "Empty cache"}</p><button onClick={()=>query.setQueryData(["private"],"Previous account")}>Seed cache</button><Link to={pathname==="/login"?"/demo/login":"/login"}>Switch family</Link></>;
  }
  const {user}=renderApp(<Probe />,"/login");
  await user.click(screen.getByRole("button",{name:"Seed cache"}));
  await user.click(screen.getByRole("link",{name:"Switch family"}));
  expect(screen.getByText("Empty cache")).toBeVisible();
  await user.click(screen.getByRole("link",{name:"Switch family"})); expect(screen.getByText("Empty cache")).toBeVisible();
});

it("retains the entered email when a lost login response reconciles to no session", async () => {
  const fetcher = vi.fn(async (url: URL | RequestInfo) => {
    if (String(url).endsWith("/login")) throw new TypeError("synthetic offline");
    return new Response(JSON.stringify({ code: "error", message: "No session" }), { status: 401 });
  });
  const api = createAuthApi({ baseUrl: "https://gateway.example.test", fetcher });
  const { user } = renderApp(<AuthSessionProvider api={api} enabled><LoginPage /></AuthSessionProvider>, "/login");
  await user.type(await screen.findByLabelText("Email"), account.email);
  await user.type(screen.getByLabelText("Mật khẩu"), "x");
  await user.click(screen.getByRole("button", { name: "Đăng nhập" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Vui lòng đăng nhập lại");
  expect(screen.getByLabelText("Email")).toHaveValue(account.email);
  expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/login"))).toHaveLength(1);
});

it("revalidates a restored page from browser history using safe reads", async () => {
  const { fetcher } = setup("/account", false, true);
  await screen.findByText(account.email);
  const before = fetcher.mock.calls.length;
  const event = new Event("pageshow");
  Object.defineProperty(event, "persisted", { value: true });
  fireEvent(window, event);
  await waitFor(() => expect(fetcher.mock.calls.length).toBeGreaterThanOrEqual(before + 2));
  expect(await screen.findByText(account.email)).toBeVisible();
  expect(fetcher.mock.calls.slice(before).every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
});

it("renders hostile account metadata as inert text without loading external avatar", async () => {
  const hostile = '<img src=x onerror="window.syntheticInjection=true">';
  const fetcher = vi.fn(async (url: URL | RequestInfo) => new Response(JSON.stringify(String(url).endsWith("/me")
    ? { code: "success", account: { ...account, fullName: hostile, avatar: "https://untrusted.example.test/avatar" } }
    : { code: "success", csrfToken: "synthetic-csrf" })));
  const api = createAuthApi({ baseUrl: "https://gateway.example.test", fetcher });
  renderApp(<AuthSessionProvider api={api} enabled><AccountPage /></AuthSessionProvider>, "/account");
  expect(await screen.findByText(hostile)).toBeVisible();
  expect(document.querySelector('img')).toBeNull();
  expect(fetcher.mock.calls.every(([url]) => String(url).startsWith("https://gateway.example.test/api/v1/auth/"))).toBe(true);
});

function rateLimitedPage(initial: string, operation: "read" | "logout") {
  const api = {
    register: vi.fn(),
    getMe: vi.fn().mockResolvedValue(account), getCsrf: vi.fn().mockResolvedValue("synthetic-csrf"),
    login: vi.fn(), completeMfaLogin: vi.fn(), logout: vi.fn().mockResolvedValue(undefined),
  } satisfies AuthApi;
  const error = new AuthError("rate", "api", 429, undefined, 60);
  if (operation === "read") api.getMe.mockRejectedValueOnce(error);
  else api.logout.mockRejectedValueOnce(error);
  const rendered = renderApp(<Routes><Route element={<AuthSessionProvider api={api} enabled><Outlet /></AuthSessionProvider>}><Route path="/login" element={<LoginPage />} /><Route path="/account" element={<AccountPage />} /></Route></Routes>, initial);
  return { ...rendered, api };
}
const flushRateLimit = async () => { await act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); }); };

it.each(["/login", "/account"])("renders session retry cooldown on %s without an automatic request", async path => {
  vi.useFakeTimers();
  const { api, unmount } = rateLimitedPage(path, "read");
  try {
    await flushRateLimit();
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("60 giây");
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(api.getMe).toHaveBeenCalledTimes(1);
    await act(async () => { vi.advanceTimersByTime(59_000); });
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("1 giây");
    await act(async () => { vi.advanceTimersByTime(1000); });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeEnabled();
    expect(api.getMe).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" })); await flushRateLimit();
    expect(api.getMe).toHaveBeenCalledTimes(2);
    expect(screen.getByText(account.email)).toBeVisible();
  } finally { unmount(); vi.useRealTimers(); }
});

it("renders logout cooldown after reconciliation and only retries on an explicit click", async () => {
  vi.useFakeTimers();
  const { api, unmount } = rateLimitedPage("/account", "logout");
  try {
    await flushRateLimit();
    fireEvent.click(screen.getByRole("button", { name: "Đăng xuất" })); await flushRateLimit();
    expect(api.getMe).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: "Đăng xuất" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("60 giây");
    fireEvent.click(screen.getByRole("button", { name: "Đăng xuất" }));
    expect(api.logout).toHaveBeenCalledTimes(1);
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(screen.getByRole("button", { name: "Đăng xuất" })).toBeEnabled();
    expect(api.logout).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Đăng xuất" })); await flushRateLimit();
    expect(api.logout).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText("Mật khẩu")).toBeVisible();
  } finally { unmount(); vi.useRealTimers(); }
});

it.each([
  ["read", undefined], ["read", "garbage"],
  ["logout", undefined], ["logout", "garbage"],
] as const)("keeps %s retry available when Retry-After is %s through the HTTP decoder", async (operation, delay) => {
  let rejected = false;
  const fetcher = vi.fn(async (url: URL | RequestInfo) => {
    const path = String(url);
    if (!rejected && path.endsWith(operation === "read" ? "/me" : "/logout")) {
      rejected = true;
      return new Response(JSON.stringify({ code: "error", message: "Rate limited" }), { status: 429, headers: delay === undefined ? undefined : { "Retry-After": delay } });
    }
    return new Response(JSON.stringify(path.endsWith("/me") ? { code: "success", account }
      : path.endsWith("/csrf") ? { code: "success", csrfToken: "synthetic-csrf" }
        : { code: "success", message: "OK" }));
  });
  const api = createAuthApi({ baseUrl: "https://gateway.example.test", fetcher });
  const { user } = renderApp(<Routes><Route element={<AuthSessionProvider api={api} enabled><Outlet /></AuthSessionProvider>}><Route path="/login" element={<LoginPage />} /><Route path="/account" element={<AccountPage />} /></Route></Routes>, operation === "read" ? "/login" : "/account");
  if (operation === "logout") {
    await screen.findByText(account.email);
    await user.click(screen.getByRole("button", { name: "Đăng xuất" }));
  }
  expect(await screen.findByRole("alert")).toHaveTextContent("Quá nhiều yêu cầu");
  expect(screen.queryByText(/Bạn có thể thử lại sau/)).not.toBeInTheDocument();
  const action = screen.getByRole("button", { name: operation === "read" ? "Thử lại" : "Đăng xuất" });
  expect(action).toBeEnabled();
  await user.click(action);
  if (operation === "read") expect(await screen.findByText(account.email)).toBeVisible();
  else expect(await screen.findByLabelText("Mật khẩu")).toBeVisible();
  expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith(operation === "read" ? "/me" : "/logout"))).toHaveLength(2);
});

it("filters admin links on AccountPage by selected tenant role and preserves tenantId", async () => {
  vi.stubEnv("VITE_REAL_AUTH_ENABLED", "true");
  vi.stubEnv("VITE_DOCUMENT_READS_ENABLED", "true");
  vi.stubEnv("VITE_EVALUATION_MANAGEMENT_ENABLED", "true");
  vi.stubEnv("VITE_AI_USAGE_REPORTS_ENABLED", "true");
  vi.stubEnv("VITE_ACTIVITY_AUDIT_ENABLED", "true");
  vi.stubEnv("VITE_CONVERSATION_LIBRARY_ENABLED", "true");
  const studentTenantId = "507f1f77bcf86cd799439011";
  const adminTenantId = "507f1f77bcf86cd799439012";
  const ts = "2026-12-12T08:00:00.000Z";
  const tenantsPayload = {
    successful: true,
    error: null,
    data: {
      tenants: [
        { id: studentTenantId, name: "Khoa CNTT", code: "CNTT", description: "", status: "active", role: "student", createdAt: ts, updatedAt: ts },
        { id: adminTenantId, name: "Khoa Toán", code: "TOAN", description: "", status: "active", role: "tenant_admin", createdAt: ts, updatedAt: ts },
      ],
      pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
    },
  };
  vi.stubGlobal("fetch", vi.fn(async (input: URL | RequestInfo) => {
    const url = String(input);
    if (url.endsWith("/api/v1/auth/me")) return new Response(JSON.stringify({ code: "success", account }));
    if (url.endsWith("/api/v1/auth/csrf")) return new Response(JSON.stringify({ code: "success", csrfToken: "synthetic-csrf" }));
    if (url.includes("/api/v1/tenants?")) return new Response(JSON.stringify(tenantsPayload));
    return new Response(JSON.stringify({ successful: true, error: null, data: { items: [], unreadCount: 0, pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } } }));
  }));

  const studentView = renderApp(<App />, `/account?tenantId=${studentTenantId}`);
  expect(await screen.findByText(account.fullName)).toBeVisible();
  expect(screen.getByRole("link", { name: "Mở không gian tài liệu" })).toHaveAttribute("href", `/workspace?tenantId=${studentTenantId}`);
  expect(screen.queryByRole("link", { name: "Đánh giá AI" })).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Báo cáo AI" })).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Nhật ký hoạt động" })).not.toBeInTheDocument();
  studentView.unmount();

  renderApp(<App />, `/account?tenantId=${adminTenantId}`);
  expect(await screen.findByRole("link", { name: "Đánh giá AI" })).toHaveAttribute("href", `/admin/evaluation?tenantId=${adminTenantId}`);
  expect(screen.getByRole("link", { name: "Báo cáo AI" })).toHaveAttribute("href", `/workspace/ai-usage?tenantId=${adminTenantId}`);
  expect(screen.getByRole("link", { name: "Nhật ký hoạt động" })).toHaveAttribute("href", `/workspace/activity?tenantId=${adminTenantId}`);
});
