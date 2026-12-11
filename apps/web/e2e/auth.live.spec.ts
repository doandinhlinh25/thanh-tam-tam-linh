import { expect, test, type Page } from "@playwright/test";
import { resolveGatewayOrigin } from "../src/shared/api/gatewayConfig.ts";

// No interception, storage-state file, retries, credential traces or automatic account cleanup.
const base = resolveGatewayOrigin(process.env.FE_E2E_BASE_URL, "");
const apiOrigin = resolveGatewayOrigin(process.env.FE_E2E_API_ORIGIN, base);

async function loginAndLogout(page: Page, email: string, password: string, setPhase: (value: string) => void) {
  setPhase("open login"); await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(password);
  const loginResponse = page.waitForResponse(response => new URL(response.url()).pathname === "/api/v1/auth/login" && response.request().method() === "POST");
  setPhase("password login"); await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  const response = await loginResponse;
  if (response.status() === 202) {
    setPhase("MFA completion");
    const otp = process.env.FE_E2E_OTP; const recovery = process.env.FE_E2E_RECOVERY_CODE;
    if (Boolean(otp) === Boolean(recovery)) throw new Error("LIVE_FACTOR_REQUIRED");
    if (otp) { await page.getByLabel("Mã xác thực", { exact: true }).fill(otp); }
    else {
      await page.getByRole("button", { name: "Dùng mã khôi phục" }).click();
      await page.getByLabel("Mã khôi phục", { exact: true }).fill(recovery!);
    }
    await page.getByRole("button", { name: "Xác minh", exact: true }).click();
  } else expect(response.status()).toBe(200);
  setPhase("account restoration"); await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByRole("heading", { name: "Tài khoản của bạn" })).toBeVisible();
  await page.reload(); await expect(page.getByRole("heading", { name: "Tài khoản của bạn" })).toBeVisible();
  expect(await page.evaluate(() => localStorage.length === 0 && sessionStorage.length === 0)).toBe(true);

  // The HttpOnly cookie stays in memory for the explicit revocation probe; never attach/log it.
  const cookie = (await page.context().cookies(apiOrigin)).find(value => value.name === "tokenAdmin");
  expect(Boolean(cookie)).toBe(true);
  const cookieHeader = `${cookie!.name}=${cookie!.value}`;
  const probe = { maxRedirects: 0, maxRetries: 0, timeout: 10_000 };
  setPhase("CSRF/Origin rejection probes");
  const csrfResponse = await page.context().request.get(apiOrigin + "/api/v1/auth/csrf", { ...probe, headers: { Cookie: cookieHeader } });
  expect(csrfResponse.status()).toBe(200);
  const csrfBody = await csrfResponse.json(); expect(typeof csrfBody.csrfToken === "string").toBe(true);
  const missingCsrf = await page.context().request.post(apiOrigin + "/api/v1/auth/logout", { ...probe, headers: { Origin: base, Cookie: cookieHeader }, data: {} });
  expect(missingCsrf.status()).toBe(403);
  const wrongOrigin = await page.context().request.post(apiOrigin + "/api/v1/auth/logout", { ...probe, headers: { Origin: "https://unapproved.example.test", Cookie: cookieHeader, "X-CSRF-Token": csrfBody.csrfToken }, data: {} });
  expect(wrongOrigin.status()).toBe(403);
  const stillActive = await page.context().request.get(apiOrigin + "/api/v1/auth/me", { ...probe, headers: { Cookie: cookieHeader } });
  expect(stillActive.status()).toBe(200);

  setPhase("logout and server revocation");
  const logoutResponse = page.waitForResponse(result => new URL(result.url()).pathname === "/api/v1/auth/logout" && result.request().method() === "POST");
  await page.getByRole("button", { name: "Đăng xuất", exact: true }).click();
  expect((await logoutResponse).status()).toBe(200); await expect(page).toHaveURL(/\/login$/);
  const revoked = await page.context().request.get(apiOrigin + "/api/v1/auth/me", { ...probe, headers: { Cookie: cookieHeader } });
  expect(revoked.status()).toBe(401);
}

test("issued account uses actual gateway cookie/MFA/reload/logout and revocation", async ({ page }) => {
  let phase = "start";
  try { await loginAndLogout(page, process.env.FE_E2E_EMAIL!, process.env.FE_E2E_PASSWORD!, value => { phase = value; }); }
  catch (error) {
    if (error instanceof Error && error.message === "LIVE_FACTOR_REQUIRED") throw new Error("BLOCKED: the isolated account requires one fresh FE_E2E_OTP or FE_E2E_RECOVERY_CODE; no factor was replayed.");
    // Do not propagate Playwright call logs that can include fill values, cookies or response bodies.
    throw new Error(`Live Auth smoke failed during ${phase}. Inspect the isolated target locally; credential-bearing diagnostics were not recorded.`);
  }
});

test("opt-in registration creates an ordinary test account and then logs in separately", async ({ page }) => {
  test.skip(process.env.FE_E2E_ALLOW_REGISTRATION !== "true", "BLOCKED: registration writes require explicit FE_E2E_ALLOW_REGISTRATION=true on an isolated target.");
  if (!process.env.FE_E2E_REGISTRATION_EMAIL || !process.env.FE_E2E_REGISTRATION_PASSWORD) throw new Error("BLOCKED: supply a fresh FE_E2E_REGISTRATION_EMAIL and FE_E2E_REGISTRATION_PASSWORD; no account was created.");
  let phase = "open signup";
  try {
    await page.goto("/signup");
    await page.getByLabel("Họ và tên").fill("FE smoke");
    await page.getByLabel("Email", { exact: true }).fill(process.env.FE_E2E_REGISTRATION_EMAIL);
    await page.getByLabel("Mật khẩu", { exact: true }).fill(process.env.FE_E2E_REGISTRATION_PASSWORD);
    await page.getByLabel("Xác nhận mật khẩu").fill(process.env.FE_E2E_REGISTRATION_PASSWORD);
    const registered = page.waitForResponse(response => new URL(response.url()).pathname === "/api/v1/auth/register" && response.request().method() === "POST");
    phase = "registration"; await page.getByRole("button", { name: "Tạo tài khoản", exact: true }).click();
    expect((await registered).status()).toBe(201); await expect(page).toHaveURL(/\/login$/);
    expect(await page.getByLabel("Mật khẩu", { exact: true }).evaluate(input => (input as HTMLInputElement).value === "")).toBe(true);
    await loginAndLogout(page, process.env.FE_E2E_REGISTRATION_EMAIL, process.env.FE_E2E_REGISTRATION_PASSWORD, value => { phase = value; });
  } catch {
    throw new Error(`Live signup smoke failed during ${phase}. No automatic register retry or account deletion was performed; inspect the isolated target locally.`);
  }
});
