import { test, expect, type Page, type Route } from "@playwright/test";
import { account } from "../src/test/authFixtures";
import { courseId, coursePage, failure, pageOf, secondTenantId, shared, tenant, tenantId, tenantPage } from "../src/test/workspaceFixtures";
import { deleted, deleting, pdf, pdfBytes, personalPage, personalRoot, workerOff } from "../src/test/personalFixtures";
import { measureNormalTextContrast } from "./helpers/textContrast";

const path = "/workspace/personal-documents";
const file = { name: pdf.fileName, mimeType: pdf.contentType, buffer: Buffer.from(pdfBytes) };
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const enter = async (page: Page, url = path) => {
  await page.goto(url);
  await page.locator("#live-tenant").selectOption(tenantId);
};

// Public response fixtures only. Separate disposable service checks cover real authorization.
async function fixture(page: Page) {
  const control = {
    labels: "available", anonymous: false, deleted: false, courseReads: 0, sharedReads: 0, lists: [] as URL[], processing: 0, content: 0,
    deletes: 0, checks: 0, holdCheck: false, posts: 0, holdPost: false, pending: undefined as Route | undefined,
    doc: { ...pdf, fileName: String(pdf.fileName) }, stage: "worker-off", unavailable: false,
    browserErrors: [] as string[],
  };
  page.on("pageerror", error => control.browserErrors.push(error.message));
  await page.route(url => url.pathname.startsWith("/api/"), async route => {
    const request = route.request(), url = new URL(request.url()), resource = url.pathname;
    const headers = request.headers();
    const ok = (data: unknown, status = 200) => route.fulfill({ status, json: shared(data) });
    if (resource.endsWith("/auth/me")) return route.fulfill(control.anonymous
      ? { status: 401, json: { code: "error", message: "Signed out" } } : { json: { code: "success", account } });
    if (resource.endsWith("/auth/logout")) {
      control.anonymous = true;
      return route.fulfill({ json: { code: "success", message: "OK" } });
    }
    if (resource.endsWith("/auth/csrf")) return route.fulfill({ json: { code: "success", csrfToken: "fixture-csrf" } });
    if (resource === "/api/v1/tenants") return ok(tenantPage([tenant, { ...tenant, id: secondTenantId, name: "Tổ chức hai" }]));
    if (resource.endsWith("/courses")) {
      control.courseReads++;
      if (control.labels === "slow") { control.pending = route; return; }
      if (control.labels === "error") return route.fulfill({ status: 503, json: failure("DEPENDENCY_UNAVAILABLE") });
      return ok(coursePage(control.labels === "empty" ? [] : undefined));
    }
    if (resource.endsWith("/documents")) { control.sharedReads++; return ok(pageOf()); }
    expect(resource.startsWith(personalRoot)).toBe(true);
    const scope = headers["x-tenant-id"];
    if (scope === secondTenantId && resource === personalRoot && request.method() === "GET") return ok(personalPage([]));
    expect(scope).toBe(tenantId);
    if (request.method() !== "GET") {
      expect(headers["x-csrf-token"]).toBe("fixture-csrf");
      expect(headers.origin).toBe(url.origin);
    }
    if (resource === personalRoot && request.method() === "POST") {
      control.posts++;
      expect(headers["content-type"]).toContain("multipart/form-data; boundary=");
      expect(headers["idempotency-key"]).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
      if (control.holdPost) { control.pending = route; return; }
      return ok(control.doc, 202);
    }
    if (resource === personalRoot) {
      control.lists.push(url);
      const empty = control.deleted || url.searchParams.has("q") || url.searchParams.has("courseId");
      return ok(personalPage(empty ? [] : [control.doc]));
    }
    const item = personalRoot + "/" + pdf.id;
    if (resource === item && request.method() === "DELETE") {
      expect(request.postData()).toBeNull();
      control.deletes++; control.deleted = true;
      return ok({ ...deleting, cleanup: { status: "PENDING", failures: 1, nextRetryAt: pdf.createdAt } }, 202);
    }
    if (resource === item + "/deletion") {
      control.checks++;
      if (control.holdCheck) { control.pending = route; return; }
      return ok(deleted);
    }
    if (resource === item) return ok(control.doc);
    if (resource === item + "/content") {
      control.content++;
      if (control.unavailable) return route.fulfill({ status: 409, json: failure("SOURCE_NOT_READY") });
      return route.fulfill({ body: pdfBytes, contentType: pdf.contentType });
    }
    if (resource === item + "/processing") {
      control.processing++;
      if (control.stage === "error") return route.fulfill({ status: 503, json: failure("DEPENDENCY_UNAVAILABLE") });
      if (control.stage === "worker-off") return ok({ ...workerOff, document: control.doc });
      if (control.stage === "zero") return ok({ ...workerOff, document: control.doc, processingAvailable: true, reasonCode: null });
      const done = control.stage === "done";
      const document = done ? { ...control.doc, status: "COMPLETED", uiStatus: "completed", pageCount: 2, chunkCount: 0 }
        : { ...control.doc, status: "QUEUED" };
      return ok({ ...workerOff, document, reasonCode: null, processingAvailable: true, stage: done ? "completed" : "queued",
        dispatch: { status: control.stage === "blocked" ? "BLOCKED" : "PENDING", failures: 0 }, pollAfterSeconds: done ? 0 : 5 });
    }
    throw new Error("Unexpected request " + resource);
  });
  return control;
}

for (const width of [390, 768, 1440]) {
  test("private library keyboard, preview, confirmation and cleanup at " + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 920 });
    const control = await fixture(page);
    const name = "Sổ tay <b>nội dung</b> " + "rất-dài".repeat(24) + ".pdf";
    control.doc.fileName = name;
    await enter(page);
    const open = button(page, "Chi tiết " + name);
    await expect(open).toBeVisible();
    expect(control.courseReads).toBe(0); expect(control.content).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("library.png"), fullPage: true });
    const contrast = await measureNormalTextContrast(page, [".personal-rows small", ".personal-rows .status-badge", ".personal-upload small", ".personal-filters input::placeholder"]);
    expect(contrast.filter(sample => sample.ratio < 4.5)).toEqual([]);
    await open.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Chi tiết tệp cá nhân" });
    await expect(dialog.getByText(/Chưa thể xử lý nội dung/)).toBeVisible();
    await expect(dialog.locator("h3 b")).toHaveCount(0);
    await expect(dialog.getByText("Chưa có dữ liệu")).toHaveCount(2);
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(control.content).toBe(0);
    await button(page, "Xem PDF").press("Enter");
    await expect(dialog.locator("object")).toHaveAttribute("data", /^blob:/);
    const preview = await dialog.locator("object").getAttribute("data");
    await page.keyboard.press("Escape"); await expect(open).toBeFocused();
    expect(await page.evaluate(url => fetch(url!).then(() => false, () => true), preview)).toBe(true);
    const trash = button(page, "Xóa " + name);
    await trash.press("Enter");
    const confirm = page.getByRole("dialog", { name: "Xóa tệp cá nhân?" });
    await expect(confirm).toContainText(tenant.name);
    expect(await confirm.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("confirmation.png") });
    await button(page, "Hủy").press("Enter"); await expect(trash).toBeFocused(); expect(control.deletes).toBe(0);
    await trash.press("Enter"); await button(page, "Xác nhận xóa").press("Enter");
    await expect(page.getByText(/Hệ thống sẽ thử dọn lại/)).toBeVisible();
    await expect(page.locator("h1")).toBeFocused();
    await expect(open).toHaveCount(0); expect(control.checks).toBe(0);
    await button(page, "Kiểm tra dọn tệp").press("Enter");
    await expect(page.getByText(/Đã dọn bản gốc/)).toBeFocused();
    expect(control.deletes).toBe(1); expect(control.checks).toBe(1);
    expect(control.browserErrors).toEqual([]);
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, location.pathname, location.search])).toEqual([0, 0, path, ""]);
  });
}
test("anonymous visitors reach login without listing files", async ({ page }) => {
  const control = await fixture(page); control.anonymous = true;
  await page.goto(path); await expect(page).toHaveURL(/\/login$/);
  expect(control.lists).toHaveLength(0);
});

test("course and library filters remain independent, even during a delayed upload", async ({ page }) => {
  const control = await fixture(page);
  await enter(page, "/workspace/documents");
  await page.locator("#live-course").selectOption(courseId);
  await expect.poll(() => control.sharedReads).toBeGreaterThan(0);
  const courseReadsBefore = control.courseReads;
  await page.getByRole("link", { name: "Tài liệu cá nhân" }).click();
  await expect(button(page, "Chi tiết " + pdf.fileName)).toBeVisible();
  const reads = control.sharedReads;
  expect(control.lists[0].searchParams.has("courseId")).toBe(false); expect(control.courseReads).toBe(courseReadsBefore);
  await button(page, "Lọc theo nhãn môn").press("Enter");
  await page.getByRole("combobox", { name: "Lọc theo nhãn môn" }).selectOption(courseId);
  await expect(page.getByText("Không tìm thấy tệp")).toBeVisible();
  expect(control.lists.at(-1)?.searchParams.get("courseId")).toBe(courseId);
  const picker = page.waitForEvent("filechooser");
  await page.locator("#personal-file").press("Enter"); await (await picker).setFiles(file);
  control.holdPost = true;
  const form = page.getByRole("form", { name: "Tải tài liệu cá nhân" });
  await form.evaluate(f => { (f as HTMLFormElement).requestSubmit(); (f as HTMLFormElement).requestSubmit(); });
  await expect(button(page, "Đang gửi…")).toBeDisabled();
  await expect.poll(() => !!control.pending).toBe(true);
  expect(control.posts).toBe(1);
  await control.pending!.fulfill({ status: 202, json: shared(pdf) });
  await expect(button(page, "Mở tệp vừa tải")).toBeVisible();
  expect(control.sharedReads).toBe(reads);
  await button(page, "Đặt lại").press("Enter");
  await expect(button(page, "Chi tiết " + pdf.fileName)).toBeVisible();
  await page.getByRole("searchbox").fill("[Đồ án] & bài 1"); await page.getByRole("searchbox").press("Enter");
  await expect(page.getByText("Không tìm thấy tệp")).toBeVisible();
  expect(control.lists.at(-1)?.searchParams.get("q")).toBe("[Đồ án] & bài 1");
  await page.locator("#live-tenant").selectOption(secondTenantId);
  await expect(page.getByText("Chưa có tệp cá nhân")).toBeVisible();
  await expect(page.getByText(pdf.fileName)).toHaveCount(0);
  expect(control.posts).toBe(1);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, location.pathname, location.search])).toEqual([0, 0, path, ""]);
});

for (const stop of ["done", "blocked", "error", "hidden", "closed", "zero"]) {
  test("only polls the visible current item every five seconds until " + stop, async ({ page }) => {
    await page.clock.install();
    const control = await fixture(page); control.stage = "queued";
    await enter(page); await button(page, "Chi tiết " + pdf.fileName).click();
    await expect(page.getByRole("dialog").getByText("Đang xếp hàng")).toBeVisible();
    expect(control.processing).toBe(1);
    await page.clock.fastForward(3000); expect(control.processing).toBe(1);
    if (stop === "closed") await page.keyboard.press("Escape");
    else if (stop === "hidden") {
      await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
        document.dispatchEvent(new Event("visibilitychange"));
      });
    } else {
      control.stage = stop; await page.clock.fastForward(2100);
      const message = stop === "done" ? /Đã xử lý/ : stop === "blocked" ? /Không chuyển được/
        : stop === "zero" ? /Chờ chuyển đến bộ xử lý/ : /Dịch vụ tạm thời/;
      await expect(page.getByRole("dialog").getByText(message)).toBeVisible();
    }
    await page.clock.fastForward(25000);
    expect(control.processing).toBe(["hidden", "closed"].includes(stop) ? 1 : 2);
    await expect(page.locator("progress")).toHaveCount(0);
  });
}

test("a not-yet-ready source never becomes a preview", async ({ page }) => {
  const control = await fixture(page); control.unavailable = true;
  await enter(page); await button(page, "Chi tiết " + pdf.fileName).click();
  await button(page, "Xem PDF").click();
  await expect(page.getByRole("alert")).toContainText("Bản gốc chưa sẵn sàng");
  await expect(page.locator("object")).toHaveCount(0);
  expect(control.content).toBe(1);
});

test("signing out while checking deletion discards the late result", async ({ page }) => {
  const control = await fixture(page);
  await enter(page);
  await button(page, "Xóa " + pdf.fileName).click(); await button(page, "Xác nhận xóa").click();
  control.holdCheck = true;
  await button(page, "Kiểm tra dọn tệp").click();
  await expect.poll(() => !!control.pending).toBe(true);
  await button(page, "Đăng xuất").click();
  await expect(page).toHaveURL(/\/login$/);
  await control.pending!.fulfill({ json: shared(deleted) });
  control.anonymous = false;
  await page.goto(path);
  await expect(page.getByText("Chọn tổ chức để mở thư viện cá nhân.")).toBeVisible();
  await page.locator("#live-tenant").selectOption(tenantId);
  await expect(page.getByText("Chưa có tệp cá nhân")).toBeVisible();
  await expect(page.getByText(/Đã dọn bản gốc/)).toHaveCount(0);
  expect(control.deletes).toBe(1); expect(control.checks).toBe(1); expect(control.posts).toBe(0);
  expect(control.browserErrors).toEqual([]);
});

test("reload drops an unconfirmed upload and keeps the duplicate warning", async ({ page }) => {
  const control = await fixture(page);
  await enter(page); control.holdPost = true;
  await page.locator("#personal-file").setInputFiles(file);
  await button(page, "Tải lên").press("Enter");
  await expect.poll(() => !!control.pending).toBe(true);
  await control.pending!.abort();
  await expect(button(page, "Thử lại cùng lượt tải")).toBeVisible();
  await page.reload(); await page.locator("#live-tenant").selectOption(tenantId);
  await expect(page.getByText(/kiểm tra danh sách trước khi gửi lại/)).toBeVisible();
  await expect(button(page, "Thử lại cùng lượt tải")).toHaveCount(0);
  await expect(page.locator("#personal-file")).toHaveValue("");
  expect(control.posts).toBe(1);
});

for (const labels of ["empty", "error", "slow"]) {
  test("search, upload, read, download and delete with " + labels + " course results", async ({ page }) => {
    const control = await fixture(page); control.labels = labels;
    await enter(page);
    await button(page, "Gắn nhãn môn").press("Enter");
    await expect.poll(() => control.courseReads).toBeGreaterThan(0);
    await page.getByRole("searchbox").fill("Bài tập"); await page.getByRole("searchbox").press("Enter");
    await expect(page.getByText("Không tìm thấy tệp")).toBeVisible();
    await page.locator("#personal-file").setInputFiles(file);
    await button(page, "Tải lên").press("Enter");
    await button(page, "Mở tệp vừa tải").press("Enter");
    const saved = page.waitForEvent("download");
    await button(page, "Tải bản gốc").press("Enter");
    expect((await saved).suggestedFilename()).toBe(pdf.fileName);
    await button(page, "Xem PDF").press("Enter");
    await expect(page.locator("object")).toHaveCount(1);
    await button(page, "Xóa tệp").press("Enter");
    await button(page, "Xác nhận xóa").press("Enter");
    await expect(page.getByText(/đang dọn bản gốc/)).toBeVisible();
    await expect(page.locator("object")).toHaveCount(0);
    expect(control.deletes).toBe(1); expect(control.posts).toBe(1);
    expect(control.sharedReads).toBe(0); expect(control.browserErrors).toEqual([]);
  });
}
