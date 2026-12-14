import { test, expect } from "@playwright/test";
import { account, signedIn, challenge, registered } from "../src/test/authFixtures";

test("signup preserves its draft and pending rejection across visible-tab rechecks", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 1000 });
  let releaseRead: (() => void) | undefined;
  let releasePost: (() => void) | undefined;
  let holdReads = false; let authenticated = false; let posts = 0;
  await page.route("**/api/v1/auth/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/register")) {
      posts++;
      await new Promise<void>(resolve => { releasePost = resolve; });
      await route.fulfill({ status: 400, json: { code: "error", message: "Synthetic rejection" } }); return;
    }
    if (path.endsWith("/me") && holdReads) await new Promise<void>(resolve => { releaseRead = resolve; });
    await route.fulfill({ status: authenticated ? 200 : 401, json: authenticated ? (path.endsWith("/me") ? { code: "success", account } : { code: "success", csrfToken: "synthetic-csrf" }) : { code: "error", message: "No session" } });
  });
  await page.goto("/signup");
  await page.getByLabel("Họ và tên").fill(account.fullName);
  await page.getByLabel("Email", { exact: true }).fill(account.email);
  await page.getByLabel("Mật khẩu", { exact: true }).fill("ExamplePass123!");
  await page.getByLabel("Xác nhận mật khẩu").fill("ExamplePass123!");
  await page.getByLabel("Email", { exact: true }).focus();
  holdReads = true;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByText("Đang kiểm tra phiên…", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue(account.email);
  await expect(page.getByRole("button", { name: "Tạo tài khoản", exact: true })).toBeDisabled();
  await page.getByRole("form", { name: "Đăng ký tài khoản" }).evaluate(form => (form as HTMLFormElement).requestSubmit());
  expect(posts).toBe(0); holdReads = false; releaseRead!();
  await expect(page.getByRole("button", { name: "Tạo tài khoản", exact: true })).toBeEnabled();
  await expect(page.getByLabel("Mật khẩu", { exact: true })).toHaveValue("ExamplePass123!");
  await expect(page.getByRole("heading", { name: "Tạo tài khoản", exact: true })).not.toBeFocused();
  await page.getByRole("button", { name: "Tạo tài khoản", exact: true }).click();
  await expect(page.getByRole("button", { name: "Đang đăng ký…", exact: true })).toBeDisabled();
  holdReads = true;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByText("Đang kiểm tra phiên…", { exact: true })).toBeVisible();
  releasePost!();
  await expect(page.getByRole("alert")).toContainText("chưa được chấp nhận");
  await expect(page.getByRole("button", { name: "Tạo tài khoản", exact: true })).toBeDisabled();
  holdReads = false; releaseRead!();
  await expect(page.getByRole("button", { name: "Tạo tài khoản", exact: true })).toBeEnabled();
  await expect(page.getByLabel("Họ và tên")).toHaveValue(account.fullName);
  await expect(page.getByLabel("Xác nhận mật khẩu")).toHaveValue("ExamplePass123!");
  expect(posts).toBe(1);
  authenticated = true;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("heading", { name: "Tài khoản của bạn" })).toBeVisible();
  await expect(page.getByLabel("Mật khẩu", { exact: true })).toHaveCount(0);
  expect(posts).toBe(1);
  expect(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }))).toEqual({ local: 0, session: 0 });
});

// Intercepted contract fixtures: these tests prove FE behavior, never gateway enforcement.
for (const width of [390, 1440]) {
  test(`registration is separate from login and survives account reload/logout at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    let authenticated = false; let registrations = 0; let logins = 0;
    const password = "ExamplePass123!";
    await page.route("**/api/v1/auth/**", async route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/register")) {
        registrations++;
        expect(route.request().postDataJSON()).toEqual({ fullName: account.fullName, email: account.email, password, confirmPassword: password });
        await route.fulfill({ status: 201, json: registered }); return;
      }
      if (path.endsWith("/login")) {
        logins++; authenticated = true;
        expect(route.request().postDataJSON()).toEqual({ email: account.email, password, rememberPassword: false });
        await route.fulfill({ json: signedIn }); return;
      }
      if (path.endsWith("/logout")) {
        expect(route.request().headers()["x-csrf-token"]).toBe("synthetic-csrf"); authenticated = false;
        await route.fulfill({ json: { code: "success", message: "OK" } }); return;
      }
      await route.fulfill({ status: authenticated ? 200 : 401, json: authenticated ? (path.endsWith("/me") ? { code: "success", account } : { code: "success", csrfToken: "synthetic-csrf" }) : { code: "error", message: "No session" } });
    });
    await page.goto("/signup");
    await expect(page.getByRole("heading", { name: "Tạo tài khoản" })).toBeFocused();
    await page.keyboard.press("Tab"); await expect(page.getByLabel("Họ và tên")).toBeFocused();
    await page.getByLabel("Họ và tên").fill(account.fullName);
    await page.getByLabel("Email", { exact: true }).fill(account.email.toUpperCase());
    await page.getByLabel("Mật khẩu", { exact: true }).fill(password);
    await page.getByLabel("Xác nhận mật khẩu").fill(password);
    await expect(page.getByRole("combobox")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`signup-${width}.png`), fullPage: true });
    await page.getByRole("button", { name: "Tạo tài khoản", exact: true }).click();
    await expect(page).toHaveURL(/\/login$/); await expect(page.getByRole("status")).toContainText("Đăng ký thành công");
    await expect(page.getByLabel("Email", { exact: true })).toHaveValue(account.email);
    await expect(page.getByLabel("Mật khẩu", { exact: true })).toHaveValue("");
    expect(registrations).toBe(1); expect(logins).toBe(0);
    expect(await page.evaluate(() => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage) }))).toEqual({ local: [], session: [] });
    await page.getByLabel("Mật khẩu", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
    await expect(page).toHaveURL(/\/account$/); await expect(page.getByText(account.email, { exact: true })).toBeVisible();
    await page.reload(); await expect(page.getByText(account.fullName, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Đăng xuất", exact: true }).click(); await expect(page).toHaveURL(/\/login$/);
    expect(registrations).toBe(1); expect(logins).toBe(1);
  });
}

for (const mode of ["email-conflict", "registration-disabled", "rate-limit", "uncertain"] as const) {
  test(`signup ${mode} keeps an honest result and never automatically retries`, async ({ page }, testInfo) => {
    let posts = 0;
    if (mode === "rate-limit") await page.clock.install({ time: new Date("2026-12-07T12:00:00Z") });
    await page.setViewportSize({ width: 390, height: 1000 });
    await page.route("**/api/v1/auth/**", async route => {
      if (!new URL(route.request().url()).pathname.endsWith("/register")) {
        await route.fulfill({ status: 401, json: { code: "error", message: "No session" } }); return;
      }
      posts++;
      if (mode === "uncertain") { await route.abort("failed"); return; }
      const status = mode === "email-conflict" ? 409 : mode === "registration-disabled" ? 403 : 429;
      const reasonCode = mode === "email-conflict" ? "REGISTRATION_EMAIL_UNAVAILABLE" : mode === "registration-disabled" ? "REGISTRATION_DISABLED" : undefined;
      await route.fulfill({ status, headers: mode === "rate-limit" ? { "Retry-After": "60" } : {}, json: { code: "error", message: "Synthetic failure", reasonCode } });
    });
    await page.goto("/signup");
    await page.getByLabel("Họ và tên").fill(account.fullName); await page.getByLabel("Email", { exact: true }).fill(account.email);
    await page.getByLabel("Mật khẩu", { exact: true }).fill("ExamplePass123!"); await page.getByLabel("Xác nhận mật khẩu").fill("ExamplePass123!");
    await page.getByRole("button", { name: "Tạo tài khoản", exact: true }).click();
    const alert = page.getByRole("alert");
    if (mode === "email-conflict") { await expect(alert).toContainText("Email này không thể sử dụng"); await expect(page.getByLabel("Email", { exact: true })).toBeFocused(); }
    if (mode === "registration-disabled") await expect(alert).toContainText("tạm đóng");
    if (mode === "rate-limit") {
      await expect(alert).toContainText("Quá nhiều yêu cầu");
      await expect(page.getByRole("button", { name: "Tạo tài khoản", exact: true })).toBeDisabled();
      await page.clock.fastForward(60_000);
      await expect(page.getByRole("button", { name: "Tạo tài khoản", exact: true })).toBeEnabled();
    }
    if (mode === "uncertain") {
      await expect(alert).toContainText("Chưa xác nhận");
      await expect(page.getByRole("button", { name: "Tạo tài khoản", exact: true })).toBeDisabled();
      await page.getByRole("button", { name: "Cho phép thử lại đăng ký" }).click();
      await expect(page.getByRole("button", { name: "Tạo tài khoản", exact: true })).toBeEnabled();
    }
    await expect(page).toHaveURL(/\/signup$/); expect(posts).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`signup-${mode}.png`), fullPage: true });
  });
}

for (const width of [390,1440]) {
  test(`account password/MFA, reload, logout and demo isolation at ${width}px`, async ({ page },testInfo) => {
    await page.setViewportSize({width,height:900});
    let authenticated=false; let mfa=false; let posts=0; let demo=false; let demoRequests=0;
    await page.route("**/api/v1/auth/**", async route=>{
      if(demo)demoRequests++;
      const request=route.request(); const path=new URL(request.url()).pathname;
      if(path.endsWith("/login")) {
        posts++; expect(request.postDataJSON()).toEqual({email:account.email,password:"x",rememberPassword:true});
        if(!mfa)authenticated=true;
        await route.fulfill({status:mfa?202:200,json:mfa?challenge:signedIn});return;
      }
      if(path.endsWith("/login/2fa")) {
        expect(request.postDataJSON()).toEqual({challengeToken:challenge.data.challengeToken,otp:"012345"}); authenticated=true;
        await route.fulfill({json:signedIn});return;
      }
      if(path.endsWith("/logout")) {
        expect(request.headers()["x-csrf-token"]).toBe("synthetic-csrf");authenticated=false;
        await route.fulfill({json:{code:"success",message:"OK"}});return;
      }
      await route.fulfill({status:authenticated?200:401,json:authenticated?(path.endsWith("/me")?{code:"success",account}:{code:"success",csrfToken:"synthetic-csrf"}):{code:"error",message:"No session"}});
    });
    const login=async()=>{
      await page.getByLabel("Email",{exact:true}).fill(account.email);
      await page.getByLabel("Mật khẩu",{exact:true}).fill("x");
      await page.getByLabel("Duy trì đăng nhập").check();
      await page.getByRole("button",{name:"Đăng nhập",exact:true}).click();
    };
    await page.goto("/login"); await login();
    await expect(page).toHaveURL(/\/account$/); await expect(page.getByText(account.email,{exact:true})).toBeVisible();
    expect(posts).toBe(1);
    await page.reload(); await expect(page.getByText(account.fullName,{exact:true})).toBeVisible();
    await expect(page.getByRole("heading",{name:"Tài khoản của bạn"})).toBeFocused();
    await page.screenshot({path:testInfo.outputPath(`account-${width}.png`)});
    await page.getByRole("button",{name:"Đăng xuất",exact:true}).click(); await expect(page).toHaveURL(/\/login$/);
    mfa=true; await login();
    await expect(page.getByRole("heading",{name:"Xác minh hai bước"})).toBeFocused();
    await expect(page.getByLabel("Mật khẩu",{exact:true})).toHaveCount(0);
    await page.getByLabel("Mã xác thực",{exact:true}).fill("012345");
    await page.screenshot({path:testInfo.outputPath(`mfa-${width}.png`)});
    await page.getByRole("button",{name:"Xác minh",exact:true}).click(); await expect(page).toHaveURL(/\/account$/);
    expect(await page.evaluate(()=>({local:Object.keys(localStorage),session:Object.keys(sessionStorage)}))).toEqual({local:[],session:[]});
    await page.getByRole("link",{name:"Xem bản demo"}).click(); demo=true;
    await page.getByRole("button",{name:/Sinh viên/}).click(); await expect(page).toHaveURL(/\/student\/home$/);
    expect(demoRequests).toBe(0);demo=false;
    await page.goto("/account"); await expect(page.getByText(account.email,{exact:true})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  });
}
test("server rejection, long metadata, 200% text zoom and keyboard recovery", async ({page},testInfo)=>{
  await page.setViewportSize({width:390,height:900});
  let authenticated=false;
  await page.route("**/api/v1/auth/**",async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith("/login")) {await route.fulfill({status:401,json:{code:"error",message:"private detail"}});return;}
    await route.fulfill({status:authenticated?200:401,json:authenticated?(path.endsWith("/me")?{code:"success",account:{...account,email:"long".repeat(35)+"@example.test",fullName:"Tên rất dài ".repeat(15)}}:{code:"success",csrfToken:"synthetic-csrf"}):{code:"error",message:"No session"}});
  });
  await page.goto("/login"); await page.getByLabel("Email",{exact:true}).fill(account.email); await page.getByLabel("Mật khẩu",{exact:true}).fill("x");
  await page.getByLabel("Mật khẩu",{exact:true}).press("Enter");
  await expect(page.getByRole("alert")).toContainText("Email hoặc mật khẩu"); await expect(page.getByRole("alert")).toBeFocused();
  await expect(page.getByLabel("Email",{exact:true})).toHaveValue(account.email);
  authenticated=true; await page.goto("/account"); await expect(page.getByRole("heading",{name:"Tài khoản của bạn"})).toBeVisible();
  // CSS zoom exercises doubled layout content in Chromium; native browser zoom remains a manual check.
  await page.locator("body").evaluate(el=>{el.style.zoom="2";});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await page.screenshot({path:testInfo.outputPath("long-account-zoom.png")});
});

test("lost login response retains only email and never automatically replays credentials", async ({ page }) => {
  let posts = 0;
  await page.route("**/api/v1/auth/**", async route => {
    if (new URL(route.request().url()).pathname.endsWith("/login")) {
      posts += 1;
      await route.abort("failed");
      return;
    }
    await route.fulfill({ status: 401, json: { code: "error", message: "No session" } });
  });
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(account.email);
  await page.getByLabel("Mật khẩu", { exact: true }).fill("synthetic-password");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Vui lòng đăng nhập lại");
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue(account.email);
  await expect(page.getByLabel("Mật khẩu", { exact: true })).toHaveValue("");
  expect(posts).toBe(1);
  expect(await page.evaluate(() => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage) }))).toEqual({ local: [], session: [] });
  await page.getByRole("link", { name: "Xem bản demo" }).click();
  await expect(page).toHaveURL(/\/demo\/login$/);
  // The URL can update before React commits the destination route.
  await expect(page.getByRole("button", { name: /Sinh viên/ })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue("");
  expect(posts).toBe(1);
});

for (const path of ["/login", "/account"]) {
  test(`session Retry-After on ${path} blocks reads until an explicit retry after expiry`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.clock.install({ time: new Date("2026-12-05T00:00:00Z") });
    await page.clock.pauseAt(new Date("2026-12-05T00:00:01Z"));
    let allowed = false; let reads = 0;
    await page.route("**/api/v1/auth/**", async route => {
      reads++;
      if (!allowed) await route.fulfill({ status: 429, headers: { "Retry-After": "60" }, json: { code: "error", message: "Rate limited" } });
      else await route.fulfill({ json: new URL(route.request().url()).pathname.endsWith("/me") ? { code: "success", account } : { code: "success", csrfToken: "synthetic-csrf" } });
    });
    await page.goto(path);
    await expect(page.getByRole("button", { name: "Thử lại", exact: true })).toBeDisabled();
    await expect(page.getByRole("status")).toContainText("60 giây");
    const initialReads = reads;
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.getByRole("link", { name: "Xem bản demo" }).focus();
    await page.screenshot({ path: testInfo.outputPath("session-cooldown.png") });
    await page.clock.fastForward(59_000);
    await expect(page.getByRole("status")).toContainText("1 giây");
    await expect(page.getByRole("button", { name: "Thử lại", exact: true })).toBeDisabled();
    await expect(page.getByRole("link", { name: "Xem bản demo" })).toBeFocused();
    expect(reads).toBe(initialReads);
    allowed = true;
    await page.clock.fastForward(1000);
    await expect(page.getByRole("button", { name: "Thử lại", exact: true })).toBeEnabled();
    await expect(page.getByRole("status")).toHaveCount(0);
    expect(reads).toBe(initialReads);
    await page.getByRole("button", { name: "Thử lại", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText(account.email, { exact: true })).toBeVisible();
    expect(reads).toBe(initialReads + 2);
  });
}

test("logout Retry-After survives reconciliation and visibility reads without replaying POST", async ({ page }, testInfo) => {
  await page.clock.install({ time: new Date("2026-12-05T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-12-05T00:00:01Z"));
  let posts = 0; let authenticated = true; let reads = 0;
  await page.route("**/api/v1/auth/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/logout")) {
      posts++;
      if (posts === 1) await route.fulfill({ status: 429, headers: { "Retry-After": "60" }, json: { code: "error", message: "Rate limited" } });
      else { authenticated = false; await route.fulfill({ json: { code: "success", message: "OK" } }); }
      return;
    }
    reads++;
    await route.fulfill({ status: authenticated ? 200 : 401, json: authenticated ? (path.endsWith("/me") ? { code: "success", account } : { code: "success", csrfToken: "synthetic-csrf" }) : { code: "error", message: "No session" } });
  });
  await page.goto("/account");
  await expect(page.getByText(account.email, { exact: true })).toBeVisible();
  const initialReads = reads;
  await page.getByRole("button", { name: "Đăng xuất", exact: true }).click();
  await expect(page.getByRole("button", { name: "Đăng xuất", exact: true })).toBeDisabled();
  await expect(page.getByRole("status")).toContainText("60 giây");
  expect(reads).toBe(initialReads + 2);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByText(account.email, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Đăng xuất", exact: true })).toBeDisabled();
  await expect(page.getByRole("status")).toContainText("60 giây");
  expect(reads).toBe(initialReads + 4);
  await page.screenshot({ path: testInfo.outputPath("logout-cooldown.png") });
  await page.clock.fastForward(59_000);
  await expect(page.getByRole("status")).toContainText("1 giây");
  await expect(page.getByRole("button", { name: "Đăng xuất", exact: true })).toBeDisabled();
  expect(posts).toBe(1);
  await page.clock.fastForward(1000);
  await expect(page.getByRole("button", { name: "Đăng xuất", exact: true })).toBeEnabled();
  expect(posts).toBe(1);
  await page.getByRole("button", { name: "Đăng xuất", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel("Mật khẩu", { exact: true })).toBeVisible();
  expect(posts).toBe(2);
});
