import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Link, Outlet, Route, Routes } from "react-router-dom";
import { renderApp } from "../../../test/renderApp";
import { account } from "../../../test/authFixtures";
import { AuthSessionProvider } from "../model/AuthSessionProvider";
import { createAuthApi, createPasswordApi } from "../api/authApi";
import { capturePasswordToken, clearPasswordToken } from "../model/passwordToken";
import { LoginPage } from "./LoginPage";
import { ForgotPasswordPage } from "./ForgotPasswordPage";
import { ResetPasswordPage } from "./ResetPasswordPage";
import contract from "../../../../../../contracts/openapi/auth-account.v1.yaml?raw";

const token = "A".repeat(43);
const required = (schema: string) => {
  const block = contract.slice(contract.indexOf(`\n    ${schema}:\n`));
  return /required: \[([^\]]+)\]/.exec(block)![1].split(",").map(field => field.trim()).sort();
};
const json = (body: unknown, status = 200, headers?: Record<string, string>) => new Response(JSON.stringify(body), { status, headers });

afterEach(() => { clearPasswordToken(); window.history.replaceState(null, "", "/"); });

function setup(initial: string, answer: (path: string) => Response = () => json({ code: "success", message: "OK" }), signedIn = false) {
  let authenticated = signedIn;
  const fetcher = vi.fn(async (url: URL | RequestInfo, _init?: RequestInit) => {
    const path = String(url);
    if (path.includes("/password/")) { const response = answer(path); if (response.ok) authenticated = false; return response; }
    if (!authenticated) return json({ code: "error", message: "No session" }, 401);
    return json(path.endsWith("/me") ? { code: "success", account } : { code: "success", csrfToken: "synthetic-csrf" });
  });
  const options = { baseUrl: "https://gateway.example.test", fetcher };
  const api = createPasswordApi(options);
  // The page reads the token from the real address bar, which the memory router does not touch.
  window.history.replaceState(null, "", initial);
  const rendered = renderApp(<><Link to={`/reset-password#token=${"B".repeat(43)}`}>second link</Link><Routes><Route element={<AuthSessionProvider api={createAuthApi(options)} enabled><Outlet /></AuthSessionProvider>}>
    <Route path="/login" element={<LoginPage />} />
    <Route path="/forgot-password" element={<ForgotPasswordPage api={api} />} />
    <Route path="/reset-password" element={<ResetPasswordPage api={api} />} />
  </Route></Routes></>, initial);
  const sent = () => fetcher.mock.calls.filter(([url]) => String(url).includes("/password/")).map(([url, init]) => ({ path: String(url), body: JSON.parse(String(init?.body)) }));
  return { ...rendered, fetcher, sent };
}

async function fill(user: ReturnType<typeof setup>["user"], password: string, confirm = password) {
  await user.type(screen.getByLabelText("Mật khẩu mới"), password);
  await user.type(screen.getByLabelText("Xác nhận mật khẩu"), confirm);
  await user.click(screen.getByRole("button", { name: "Lưu mật khẩu" }));
}

it("keeps the token in memory only and removes it from the address bar", () => {
  const replace = vi.fn();
  expect(capturePasswordToken({ hash: `#token=${token}`, pathname: "/reset-password" }, replace)).toBe(token);
  expect(replace).toHaveBeenCalledWith("/reset-password");
  expect(capturePasswordToken({ hash: "", pathname: "/reset-password" }, replace)).toBe(token);
  expect(capturePasswordToken({ hash: "#token=short", pathname: "/reset-password" }, replace)).toBe("");
  expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(token);
});

it("does not offer a reset email that the server cannot send", async () => {
  setup("/login");
  await screen.findByLabelText("Email");
  expect(screen.getByRole("link", { name: "Tạo tài khoản" })).toHaveAttribute("href", "/signup");
  expect(screen.queryByRole("link", { name: /Quên mật khẩu/ })).not.toBeInTheDocument();
});

it("requests a link without revealing accounts", async () => {
  const { user, sent } = setup("/forgot-password");
  await user.type(await screen.findByLabelText("Email"), "Student@Example.test");
  await user.click(screen.getByRole("button", { name: "Gửi liên kết" }));
  expect(await screen.findByText(/có tài khoản, liên kết đặt lại mật khẩu sẽ được gửi/)).toHaveFocus();
  expect(Object.keys(sent()[0].body).sort()).toEqual(required("ForgotPassword"));
  expect(sent()).toEqual([{ path: "https://gateway.example.test/api/v1/auth/password/forgot", body: { email: "student@example.test" } }]);
});

it("validates the address and reports how long a rate limit lasts", async () => {
  const { user, sent } = setup("/forgot-password", () => json({ code: "error", message: "Too many" }, 429, { "Retry-After": "900" }));
  await user.type(await screen.findByLabelText("Email"), "not-an-email");
  await user.click(screen.getByRole("button", { name: "Gửi liên kết" }));
  expect(screen.getByRole("alert")).toHaveTextContent("email hợp lệ");
  expect(sent()).toHaveLength(0);
  await user.clear(screen.getByLabelText("Email")); await user.type(screen.getByLabelText("Email"), "a@example.test");
  await user.click(screen.getByRole("button", { name: "Gửi liên kết" }));
  expect(await screen.findByText(/sau khoảng 15 phút/)).toBeVisible();
});

it("sets a new password once the rules are met", async () => {
  const { user, sent } = setup(`/reset-password#token=${token}`);
  await screen.findByLabelText("Mật khẩu mới");
  expect(window.location.hash).toBe("");
  await fill(user, "short");
  expect(screen.getByRole("alert")).toHaveTextContent("ít nhất 12 ký tự");
  await user.clear(screen.getByLabelText("Mật khẩu mới")); await user.clear(screen.getByLabelText("Xác nhận mật khẩu"));
  await fill(user, "long-enough-password", "long-enough-passwore");
  expect(screen.getByRole("alert")).toHaveTextContent("chưa khớp");
  expect(sent()).toHaveLength(0);
  await user.clear(screen.getByLabelText("Mật khẩu mới")); await user.clear(screen.getByLabelText("Xác nhận mật khẩu"));
  await fill(user, "long-enough-password");
  expect(await screen.findByText(/Đã đặt mật khẩu mới/)).toHaveFocus();
  expect(sent()).toEqual([{ path: "https://gateway.example.test/api/v1/auth/password/reset", body: { token, password: "long-enough-password", confirmPassword: "long-enough-password" } }]);
});

it("sends every field the contract requires", async () => {
  const { user, sent } = setup(`/reset-password#token=${token}`);
  await screen.findByLabelText("Mật khẩu mới");
  await fill(user, "long-enough-password");
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(Object.keys(sent()[0].body).sort()).toEqual(required("ResetPassword"));
});

it("rejects more than 72 bytes before sending", async () => {
  const { user, sent } = setup(`/reset-password#token=${token}`);
  await screen.findByLabelText("Mật khẩu mới");
  await fill(user, "ệ".repeat(25));
  expect(screen.getByRole("alert")).toHaveTextContent("72 byte");
  expect(sent()).toHaveLength(0);
});

it("says whom to ask when the token is spent, and keeps the form when the server is down", async () => {
  let status = 502;
  const { user } = setup(`/reset-password#token=${token}`, () => status === 502 ? new Response("bad gateway", { status }) : json({ code: "error", message: "Token" }, status));
  await screen.findByLabelText("Mật khẩu mới");
  await fill(user, "long-enough-password");
  expect(await screen.findByRole("alert")).toHaveTextContent("Vui lòng thử lại");
  status = 400;
  await user.click(screen.getByRole("button", { name: "Lưu mật khẩu" }));
  expect(await screen.findByText(/đã hết hạn hoặc đã được dùng/)).toBeVisible();
  expect(screen.getByText(/liên hệ người đã gửi liên kết/)).toBeVisible();
  expect(screen.queryByRole("link", { name: "Gửi liên kết mới" })).not.toBeInTheDocument();
});

it("uses a second link opened in the same tab", async () => {
  const { user, sent } = setup(`/reset-password#token=${token}`);
  await screen.findByLabelText("Mật khẩu mới");
  window.history.replaceState(null, "", `/reset-password#token=${"B".repeat(43)}`);
  await user.click(screen.getByRole("link", { name: "second link" }));
  await waitFor(() => expect(window.location.hash).toBe(""));
  await fill(user, "long-enough-password");
  await waitFor(() => expect(sent()[0]?.body.token).toBe("B".repeat(43)));
});

it("clears the address bar again when the same link is opened twice", async () => {
  const { user } = setup(`/reset-password#token=${token}`);
  await screen.findByLabelText("Mật khẩu mới");
  for (let attempt = 0; attempt < 2; attempt += 1) {
    window.history.replaceState(null, "", `/reset-password#token=${"B".repeat(43)}`);
    await user.click(screen.getByRole("link", { name: "second link" }));
    await waitFor(() => expect(window.location.hash).toBe(""));
  }
});

it("asks for the link when there is no token", async () => {
  setup("/reset-password");
  expect(await screen.findByText(/cần liên kết đặt mật khẩu/)).toBeVisible();
  expect(screen.queryByLabelText("Mật khẩu mới")).not.toBeInTheDocument();
});

it("rechecks the session after a reset, so a signed-in browser does not stay signed in", async () => {
  const { user, fetcher } = setup(`/reset-password#token=${token}`, undefined, true);
  await screen.findByLabelText("Mật khẩu mới");
  const reads = () => fetcher.mock.calls.filter(([url]) => String(url).endsWith("/me")).length;
  await waitFor(() => expect(reads()).toBeGreaterThan(0));
  const before = reads();
  await fill(user, "long-enough-password");
  await waitFor(() => expect(reads()).toBeGreaterThan(before));
  fireEvent.click(screen.getByRole("link", { name: "Về trang đăng nhập" }));
  expect(await screen.findByLabelText("Mật khẩu")).toBeVisible();
});
