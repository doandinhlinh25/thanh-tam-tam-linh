import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import App from "../../../app/App";
import { renderApp } from "../../../test/renderApp";
import { account, registered, signedIn } from "../../../test/authFixtures";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const password = "ExamplePass123!";
function setup(respond: () => Response | Promise<Response> = () => new Response(JSON.stringify(registered), { status: 201 }), existing = false) {
  let authenticated = existing;
  let readReply: (() => Promise<Response>) | undefined;
  const fetcher = vi.fn(async (url: URL | RequestInfo, init?: RequestInit) => {
    const path = String(url);
    if (path.endsWith("/me") && readReply) return readReply();
    if (path.endsWith("/register")) return respond();
    if (path.endsWith("/login")) { authenticated = true; return new Response(JSON.stringify(signedIn)); }
    if (path.endsWith("/logout")) { authenticated = false; expect(init?.headers).toEqual({ "X-CSRF-Token": "synthetic-csrf" }); return new Response(JSON.stringify({ code: "success", message: "OK" })); }
    return new Response(JSON.stringify(authenticated ? (path.endsWith("/me") ? { code: "success", account } : { code: "success", csrfToken: "synthetic-csrf" }) : { code: "error", message: "No session" }), { status: authenticated ? 200 : 401 });
  });
  vi.stubEnv("VITE_REAL_AUTH_ENABLED", "true"); vi.stubGlobal("fetch", fetcher);
  return { ...renderApp(<App />, "/signup"), fetcher, setReadReply: (reply: () => Promise<Response>) => { readReply = reply; }, setAuthenticated: (value: boolean) => { authenticated = value; } };
}
function deferredResponse() {
  let resolve!: (value: Response) => void;
  return { promise: new Promise<Response>(done => { resolve = done; }), resolve: (value: Response) => resolve(value) };
}
function returnToTab() {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  act(() => document.dispatchEvent(new Event("visibilitychange")));
}
async function submitSignup(user: ReturnType<typeof renderApp>["user"]) {
  await screen.findByRole("form", { name: "Đăng ký tài khoản" });
  for (const [label, value] of [["Họ và tên", "  Người học thử  "], ["Email", ` ${account.email.toUpperCase()} `], ["Mật khẩu", password], ["Xác nhận mật khẩu", password]]) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  await user.click(screen.getByRole("button", { name: "Tạo tài khoản" }));
}
it("registers anonymously, returns to login with email only, then preserves login/restore/logout", async () => {
  const { user, fetcher } = setup(); await submitSignup(user);
  await screen.findByRole("heading", { name: "Đăng nhập" });
  expect(screen.getByRole("status")).toHaveTextContent("Đăng ký thành công");
  expect(screen.getByLabelText("Email")).toHaveValue(account.email); expect(screen.getByLabelText("Mật khẩu")).toHaveValue("");
  expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/login"))).toHaveLength(0);
  const post = fetcher.mock.calls.find(([url]) => String(url).endsWith("/register"));
  expect(JSON.parse(String(post?.[1]?.body))).toEqual({ fullName: "Người học thử", email: account.email, password, confirmPassword: password });
  expect(localStorage.length).toBe(0); expect(sessionStorage.length).toBe(0);
  await user.type(screen.getByLabelText("Mật khẩu"), "x"); await user.click(screen.getByRole("button", { name: "Đăng nhập" }));
  expect(await screen.findByText(account.fullName)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Đăng xuất" }));
  expect(await screen.findByRole("heading", { name: "Đăng nhập" })).toBeVisible();
});
it("does not register a replacement account when already authenticated", async () => {
  const { fetcher } = setup(undefined, true);
  expect(await screen.findByText(account.email)).toBeVisible();
  expect(screen.queryByRole("form", { name: "Đăng ký tài khoản" })).toBeNull();
  expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/register"))).toHaveLength(0);
});
it.each([
  [400, undefined, "chưa được chấp nhận"], [413, undefined, "chưa được chấp nhận"],
  [403, "REGISTRATION_DISABLED", "tạm đóng"], [403, undefined, "chưa được cho phép"],
])("handles deterministic rejection %i %s without losing input", async (status, reasonCode, text) => {
  const { user, fetcher } = setup(() => new Response(JSON.stringify({ code: "error", message: "private server detail", reasonCode }), { status: status as number }));
  await submitSignup(user);
  expect(await screen.findByRole("alert")).toHaveTextContent(text as string);
  expect(screen.queryByText("private server detail")).toBeNull();
  expect(screen.getByLabelText("Mật khẩu")).toHaveValue(password);
  expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/register"))).toHaveLength(1);
});
it("maps email unavailable to its field without claiming whether an account exists", async () => {
  const { user } = setup(() => new Response(JSON.stringify({ code: "error", message: "private", reasonCode: "REGISTRATION_EMAIL_UNAVAILABLE" }), { status: 409 }));
  await submitSignup(user);
  expect(await screen.findByRole("alert")).toHaveTextContent("Email này không thể sử dụng");
  expect(screen.getByLabelText("Email")).toHaveFocus(); expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
});
it("keeps a rate-limited registration disabled with no automatic POST", async () => {
  const { user, fetcher } = setup(() => new Response(JSON.stringify({ code: "error", message: "rate" }), { status: 429, headers: { "Retry-After": "60" } }));
  await submitSignup(user);
  expect(await screen.findByRole("alert")).toHaveTextContent("Quá nhiều yêu cầu");
  expect(screen.getByRole("button", { name: "Tạo tài khoản" })).toBeDisabled();
  expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/register"))).toHaveLength(1);
});
it.each(["network", "proxy", "malformed", "different-email"])("requires explicit recovery after an uncertain %s result", async mode => {
  const { user, fetcher } = setup(() => {
    if (mode === "network") throw new TypeError("synthetic offline");
    if (mode === "proxy") return new Response("unavailable", { status: 502 });
    return new Response(JSON.stringify(mode === "malformed" ? {} : { ...registered, account: { ...registered.account, email: "other@example.com" } }), { status: 201 });
  });
  await submitSignup(user);
  expect(await screen.findByRole("alert")).toHaveTextContent("Chưa xác nhận");
  expect(screen.getByRole("button", { name: "Tạo tài khoản" })).toBeDisabled();
  expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/register"))).toHaveLength(1);
  expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/me"))).toHaveLength(1);
  await user.click(screen.getByRole("button", { name: "Cho phép thử lại đăng ký" }));
  expect(screen.getByRole("button", { name: "Tạo tài khoản" })).toBeEnabled();
  expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/register"))).toHaveLength(1);
});
it("ignores a late successful POST after leaving signup for demo", async () => {
  let resolve!: (value: Response) => void;
  const { user, fetcher } = setup(() => new Promise<Response>(done => { resolve = done; }));
  await submitSignup(user); await user.click(screen.getByRole("link", { name: "Xem bản demo" }));
  expect(await screen.findByRole("button", { name: /Sinh viên/ })).toBeVisible();
  await act(async () => resolve(new Response(JSON.stringify(registered), { status: 201 })));
  await waitFor(() => expect(screen.getByRole("button", { name: /Sinh viên/ })).toBeVisible());
  expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/register"))).toHaveLength(1);
});

it("keeps the mounted draft and blocks submits through an anonymous tab recheck", async () => {
  const { user, fetcher, setReadReply } = setup();
  await screen.findByRole("form", { name: "Đăng ký tài khoản" });
  const name = screen.getByLabelText("Họ và tên");
  const email = screen.getByLabelText("Email");
  fireEvent.change(name, { target: { value: "Người học thử" } });
  fireEvent.change(email, { target: { value: account.email } });
  fireEvent.change(screen.getByLabelText("Mật khẩu"), { target: { value: password } });
  fireEvent.change(screen.getByLabelText("Xác nhận mật khẩu"), { target: { value: password } });
  await user.click(email);
  const read = deferredResponse(); setReadReply(() => read.promise); returnToTab();
  expect(await screen.findByText("Đang kiểm tra phiên…")).toBeVisible();
  expect(screen.getByLabelText("Họ và tên")).toBe(name);
  expect(screen.getByRole("button", { name: "Tạo tài khoản" })).toBeDisabled();
  fireEvent.submit(screen.getByRole("form", { name: "Đăng ký tài khoản" }));
  expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/register"))).toHaveLength(0);
  await act(async () => read.resolve(new Response(JSON.stringify({ code: "error", message: "No session" }), { status: 401 })));
  expect(screen.getByLabelText("Email")).toBe(email);
  expect(email).toHaveValue(account.email); expect(name).toHaveValue("Người học thử");
  expect(screen.getByLabelText("Mật khẩu")).toHaveValue(password);
  expect(screen.getByLabelText("Xác nhận mật khẩu")).toHaveValue(password);
  expect(screen.getByRole("heading", { name: "Tạo tài khoản" })).not.toHaveFocus();
  expect(screen.getByRole("button", { name: "Tạo tài khoản" })).toBeEnabled();
  await user.click(screen.getByRole("link", { name: "Đăng nhập" }));
  expect(await screen.findByLabelText("Mật khẩu")).toHaveValue("");
  expect(localStorage.length).toBe(0); expect(sessionStorage.length).toBe(0);
});

it("retains pending and rejected registration through session-read errors and recovery without replay", async () => {
  const post = deferredResponse(); const read = deferredResponse();
  const { user, fetcher, setReadReply } = setup(() => post.promise);
  await submitSignup(user);
  const name = screen.getByLabelText("Họ và tên");
  setReadReply(() => read.promise); returnToTab();
  expect(await screen.findByText("Đang kiểm tra phiên…")).toBeVisible();
  expect(screen.getByLabelText("Họ và tên")).toBe(name);
  expect(screen.getByRole("button", { name: "Đang đăng ký…" })).toBeDisabled();
  await act(async () => post.resolve(new Response(JSON.stringify({ code: "error", message: "Invalid" }), { status: 400 })));
  await act(async () => read.resolve(new Response("unavailable", { status: 502 })));
  expect(screen.getByLabelText("Mật khẩu")).toHaveValue(password);
  expect(screen.getByRole("button", { name: "Tạo tài khoản" })).toBeDisabled();
  const retry = deferredResponse(); setReadReply(() => retry.promise);
  await user.click(screen.getByRole("button", { name: "Thử lại" }));
  await act(async () => retry.resolve(new Response(JSON.stringify({ code: "error", message: "No session" }), { status: 401 })));
  expect(screen.getByLabelText("Họ và tên")).toBe(name);
  expect(screen.getByLabelText("Mật khẩu")).toHaveValue(password);
  expect(screen.getByRole("alert")).toHaveTextContent("chưa được chấp nhận");
  expect(screen.getByRole("button", { name: "Tạo tài khoản" })).toBeEnabled();
  expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/register"))).toHaveLength(1);
});

it("discards signup inputs and redirects when tab revalidation confirms an authenticated account", async () => {
  const { fetcher, setReadReply, setAuthenticated } = setup();
  await screen.findByRole("form", { name: "Đăng ký tài khoản" });
  fireEvent.change(screen.getByLabelText("Mật khẩu"), { target: { value: password } });
  const read = deferredResponse(); setReadReply(() => read.promise); returnToTab();
  setAuthenticated(true);
  await act(async () => read.resolve(new Response(JSON.stringify({ code: "success", account }))));
  expect(await screen.findByRole("heading", { name: "Tài khoản của bạn" })).toBeVisible();
  expect(screen.queryByLabelText("Mật khẩu")).toBeNull();
  expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/register"))).toHaveLength(0);
});
