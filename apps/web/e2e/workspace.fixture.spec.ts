import { test, expect, type Page, type Route } from "@playwright/test";
import { account } from "../src/test/authFixtures";
import { measureNormalTextContrast } from "./helpers/textContrast";
import { completed, courseId, coursePage, dashboard, document, failure, pageOf, processing, secondTenantId, shared, tenant, tenantId, tenantPage } from "../src/test/workspaceFixtures";

// Intercepted contract fixtures verify browser behavior, not gateway/server ACL.
async function fixture(page: Page) {
  const control = {
    terminal: false, failed: false, processing: false, processingReads: 0, documentReads: 0, authReads: 0,
    status: 200, retryAfter: "", role: "tenant_admin", requests: [] as URL[],
    holdDetail: false, pendingDetails: [] as Route[], sessionValid: true,
    cancelledDetails: 0,
  };
  page.on("requestfailed", request => {
    if (new URL(request.url()).pathname.endsWith(`/documents/${document.id}`) && request.failure()?.errorText.includes("ABORTED")) control.cancelledDetails++;
  });
  const currentDocument = () => control.failed ? { ...document, rawStatus: "FAILED", uiStatus: "failed", error: { reasonCode: "INGESTION_FAILED", message: "Không thể xử lý tài liệu.", retryable: true } } : control.terminal ? completed : control.processing ? { ...document, rawStatus: "PROCESSING", uiStatus: "processing" } : document;
  await page.route("**/api/v1/**", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    control.requests.push(url);
    expect(request.method()).toBe("GET");
    if (path.endsWith("/auth/me")) { control.authReads++; await route.fulfill({ status: control.sessionValid ? 200 : 401, json: control.sessionValid ? { code: "success", account } : { code: "error", message: "Synthetic expired session" } }); return; }
    if (path.endsWith("/auth/csrf")) { await route.fulfill({ json: { code: "success", csrfToken: "synthetic-csrf" } }); return; }
    if (path === "/api/v1/tenants") { await route.fulfill({ json: shared(tenantPage([{ ...tenant, role: control.role }, { ...tenant, id: secondTenantId, name: "Tổ chức thứ hai", role: control.role }])) }); return; }
    if (path.endsWith("/courses")) { await route.fulfill({ json: shared(path.includes(secondTenantId) ? coursePage([]) : coursePage()) }); return; }
    if (path.endsWith("/dashboard")) { await route.fulfill({ json: { code: "success", data: dashboard } }); return; }
    expect(request.headers()["x-tenant-id"]).toBe(path.includes(secondTenantId) ? secondTenantId : tenantId);
    if (control.status !== 200) { await route.fulfill({ status: control.status, headers: control.retryAfter ? { "Retry-After": control.retryAfter } : {}, json: failure(control.status === 401 ? "SESSION_INVALID" : control.status === 403 ? "ACCESS_DENIED" : "RETRY_RATE_LIMITED") }); return; }
    if (path.endsWith("/processing")) {
      control.processingReads++;
      await route.fulfill({ json: shared({ ...processing, document: currentDocument(), pollAfterSeconds: control.terminal || control.failed ? 0 : 5 }) }); return;
    }
    if (path.endsWith(`/documents/${document.id}`)) {
      if (control.holdDetail) { control.pendingDetails.push(route); return; }
      await route.fulfill({ json: shared(currentDocument()) }); return;
    }
    if (path.endsWith("/documents")) {
      control.documentReads++;
      const items = path.includes(secondTenantId) || url.searchParams.has("q") || url.searchParams.get("status") === "failed" ? [] : [currentDocument()];
      await route.fulfill({ json: shared(pageOf(items, Number(url.searchParams.get("page")), items.length ? 21 : 0)) }); return;
    }
    throw new Error(`Unexpected public request: ${path}`);
  });
  return control;
}
async function enter(page: Page, path = "/workspace/documents") {
  await page.goto(path);
  await page.getByLabel("Tổ chức", { exact: true }).selectOption(tenantId);
}

for (const width of [390, 1440]) {
  test(`dashboard → document detail, server filters, keyboard and layout at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 950 });
    const control = await fixture(page);
    await enter(page, "/workspace/dashboard");
    await expect(page.getByRole("heading", { name: "Tổng quan", exact: true })).toBeVisible();
    await expect(page.getByText(/Báo cáo chưa đầy đủ/)).toBeVisible();
    await expect(page.getByText("Chưa có dữ liệu", { exact: true })).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`dashboard-${width}.png`), fullPage: true });
    await page.getByRole("button", { name: document.fileName, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Chi tiết tài liệu", exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("QUEUED", { exact: true })).toBeVisible();
    await expect(dialog.getByText("Chưa có nội dung trích xuất.")).toBeVisible();
    await expect(dialog.locator("progress")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`detail-${width}.png`), fullPage: true });
    await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0);
    const open = page.getByRole("button", { name: `Xem ${document.fileName}`, exact: true });
    await open.focus(); await page.keyboard.press("Enter"); await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape"); await expect(open).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole("button", { name: "Trang sau", exact: true }).click();
    await expect.poll(() => control.requests.filter(url => url.pathname.endsWith("/documents")).at(-1)?.searchParams.get("page")).toBe("2");
    await page.getByRole("searchbox").fill("[RAG] & chương 1"); await page.getByRole("searchbox").press("Enter");
    await expect(page.getByText("Không tìm thấy tài liệu", { exact: true })).toBeVisible();
    expect(control.requests.at(-1)?.searchParams.get("q")).toBe("[RAG] & chương 1");
    expect(control.requests.at(-1)?.searchParams.get("page")).toBe("1");
    await page.getByRole("combobox", { name: "Lọc theo trạng thái" }).selectOption("failed");
    await expect.poll(() => control.requests.at(-1)?.searchParams.get("status")).toBe("failed");
    await page.getByRole("button", { name: "Xóa bộ lọc", exact: true }).click(); await expect(open).toBeVisible();
    await page.getByLabel("Môn học", { exact: true }).selectOption(courseId);
    await expect.poll(() => control.requests.at(-1)?.searchParams.get("courseId")).toBe(courseId);
    await page.getByLabel("Tổ chức", { exact: true }).selectOption(secondTenantId);
    await expect(page.getByText("Không tìm thấy tài liệu", { exact: true })).toBeVisible();
    await expect(open).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }))).toEqual({ local: 0, session: 0 });
  });
}

test("processing polls after five seconds, stops on terminal, refreshes list and renders inert text", async ({ page }) => {
  await page.clock.install();
  const control = await fixture(page); await enter(page);
  await page.getByRole("button", { name: `Xem ${document.fileName}`, exact: true }).click();
  await expect.poll(() => control.processingReads).toBe(1);
  control.terminal = true;
  await page.clock.fastForward(5000);
  await expect.poll(() => control.processingReads).toBe(2);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("COMPLETED", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Đã dừng tự động cập nhật.")).toBeVisible();
  await expect(dialog.getByText(completed.extractedText!, { exact: true })).toBeVisible();
  expect(await page.evaluate(() => "pwned" in window)).toBe(false);
  await page.clock.fastForward(20000); expect(control.processingReads).toBe(2);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("table").getByText("Hoàn tất", { exact: true })).toBeVisible();
});

test("closing details cancels polling; hidden pages start no new reads", async ({ page }) => {
  await page.clock.install();
  const control = await fixture(page); await enter(page);
  await page.getByRole("button", { name: `Xem ${document.fileName}` }).click();
  await expect.poll(() => control.processingReads).toBe(1);
  await page.keyboard.press("Escape"); await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.clock.fastForward(6000);
  expect(control.processingReads).toBe(1);
  await page.getByRole("button", { name: `Xem ${document.fileName}` }).click();
  await expect.poll(() => control.processingReads).toBe(2);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.getByText("Tạm dừng cập nhật khi trang bị ẩn.")).toBeVisible();
  const before = control.requests.length;
  await page.clock.fastForward(15000); expect(control.requests.length).toBe(before);
});

for (const status of [403, 429, 503, 504]) {
  test(`HTTP ${status} stops polling and waits for explicit retry without logging out`, async ({ page }) => {
    await page.clock.install();
    const control = await fixture(page); await enter(page);
    await expect(page.getByText(document.fileName, { exact: true })).toBeVisible();
    const initialAuthReads = control.authReads;
    control.status = status; control.retryAfter = status === 429 ? "30" : "";
    await page.clock.fastForward(5000);
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByText(document.fileName, { exact: true })).toHaveCount(0);
    const before = control.requests.length;
    await page.clock.fastForward(10000); expect(control.requests.length).toBe(before);
    const retry = page.getByRole("button", { name: "Thử lại", exact: true });
    if (status === 429) {
      await expect(retry).toBeDisabled();
      await page.clock.fastForward(20000); await expect(retry).toBeEnabled();
      expect(control.requests.length).toBe(before);
    }
    await expect(page.getByRole("button", { name: "Đăng xuất", exact: true })).toBeVisible();
    expect(control.authReads).toBe(initialAuthReads);
    control.status = 200;
    await retry.click(); await expect(page.getByText(document.fileName, { exact: true })).toBeVisible();
  });
}

test("student has document navigation and server denies management dashboard", async ({ page }) => {
  const control = await fixture(page); control.role = "student";
  await enter(page, "/workspace");
  await expect(page).toHaveURL(/\/workspace\/documents$/);
  await expect(page.getByRole("link", { name: "Tổng quan", exact: true })).toHaveCount(0);
  expect(control.requests.some(url => url.pathname.endsWith("/dashboard"))).toBe(false);
});

test("processing failure is terminal and refreshes the visible list", async ({ page }) => {
  await page.clock.install();
  const control = await fixture(page); await enter(page);
  await page.getByRole("button", { name: `Xem ${document.fileName}` }).click();
  await expect.poll(() => control.processingReads).toBe(1);
  control.failed = true;
  await page.clock.fastForward(5000);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("FAILED", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Đã dừng tự động cập nhật.")).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveText("Không thể xử lý tài liệu.");
  const before = control.processingReads;
  await page.clock.fastForward(15000); expect(control.processingReads).toBe(before);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("table").getByText("Thất bại", { exact: true })).toBeVisible();
});

test("a processing 429 stops reads and blocks explicit retry until Retry-After", async ({ page }) => {
  await page.clock.install();
  const control = await fixture(page); await enter(page);
  await page.getByRole("button", { name: `Xem ${document.fileName}` }).click();
  await expect.poll(() => control.processingReads).toBe(1);
  const initialAuth = control.authReads;
  control.status = 429; control.retryAfter = "30";
  await page.clock.fastForward(5000);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toContainText("Quá nhiều yêu cầu");
  const retry = dialog.getByRole("button", { name: "Thử lại", exact: true });
  await expect(retry).toBeDisabled();
  const before = control.requests.length;
  await page.clock.fastForward(29000);
  await expect(retry).toBeDisabled(); expect(control.requests.length).toBe(before);
  await page.clock.fastForward(1000); await expect(retry).toBeEnabled();
  expect(control.requests.length).toBe(before);
  control.status = 200;
  await retry.click(); await expect(dialog.getByText("QUEUED", { exact: true })).toBeVisible();
  expect(control.authReads).toBe(initialAuth);
});

for (const action of ["close", "course", "tenant", "navigate", "session"] as const) {
  test(`pending detail is cancelled and cannot return after ${action}`, async ({ page }) => {
    const control = await fixture(page); control.holdDetail = true;
    await enter(page);
    await page.getByRole("button", { name: `Xem ${document.fileName}` }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Đang tải chi tiết…")).toBeVisible();
    await expect.poll(() => control.pendingDetails.length).toBeGreaterThan(0);
    const cancellationsBefore = control.cancelledDetails;
    try {
      if (action === "close") await page.keyboard.press("Escape");
      else {
        // An open modal keeps the underlying controls inert. Release it through
        // the explicit close action before choosing another scope in the UI.
        if (action === "course" || action === "tenant" || action === "navigate") {
          await page.keyboard.press("Escape");
          if (action === "course") await page.getByLabel("Môn học", { exact: true }).selectOption(courseId);
          if (action === "tenant") await page.getByLabel("Tổ chức", { exact: true }).selectOption(secondTenantId);
          if (action === "navigate") await page.getByRole("link", { name: "Tổng quan", exact: true }).click();
        } else {
          control.sessionValid = false;
          await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
          await expect(page).toHaveURL(/\/login$/);
        }
      }
      await expect(dialog).toHaveCount(0);
      await expect.poll(() => control.cancelledDetails).toBeGreaterThan(cancellationsBefore);
      for (const route of control.pendingDetails) await route.fulfill({ json: shared(completed) }).catch(() => undefined);
      await expect(dialog).toHaveCount(0);
      expect(control.processingReads).toBe(0);
    } finally {
      for (const route of control.pendingDetails) await route.abort().catch(() => undefined);
    }
  });
}

for (const width of [390, 768, 1440]) {
  test(`workspace metadata text meets WCAG AA contrast at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 950 });
    await fixture(page); await enter(page, "/workspace/dashboard");
    await expect(page.getByText(/Báo cáo chưa đầy đủ/)).toBeVisible();
    const dashboardContrast = await measureNormalTextContrast(page, [".page-description", ".stat-label", ".muted-copy"]);
    await page.getByRole("button", { name: document.fileName, exact: true }).click();
    await expect(page.getByRole("dialog").getByText("QUEUED", { exact: true })).toBeVisible();
    const detailContrast = await measureNormalTextContrast(page, [".detail-title-row p", ".live-detail .muted-copy", ".live-metrics dt"]);
    const samples = [...dashboardContrast, ...detailContrast];
    await testInfo.attach("workspace-text-contrast", { body: JSON.stringify(samples, null, 2), contentType: "application/json" });
    expect(samples.filter(sample => sample.ratio < 4.5), "Normal-size metadata must have contrast >=4.5:1").toEqual([]);
    expect(parseFloat(detailContrast.find(sample => sample.selector === ".detail-title-row p")!.fontSize)).toBeGreaterThanOrEqual(12);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`contrast-${width}.png`), fullPage: true });
  });

  test(`document list, empty state and every status meet WCAG AA contrast at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 950 });
    await page.clock.install();
    const control = await fixture(page); await enter(page);
    await expect(page.getByRole("table")).toBeVisible();
    const samples = await measureNormalTextContrast(page, [
      ".live-workspace th:not(:last-child)", ".live-workspace .document-name-cell strong",
      ".live-workspace .document-name-cell span", ".live-workspace .pagination > span",
      ".live-workspace .search-field input::placeholder",
    ]);
    await page.screenshot({ path: testInfo.outputPath(`list-contrast-${width}.png`), fullPage: true });
    const cases = [
      ["pending", "QUEUED", "Chờ xử lý"], ["processing", "PROCESSING", "Đang xử lý"],
      ["completed", "COMPLETED", "Hoàn tất"], ["failed", "FAILED", "Thất bại"],
    ] as const;
    for (const [status, rawStatus, label] of cases) {
      control.processing = status === "processing"; control.terminal = status === "completed"; control.failed = status === "failed";
      const refresh = page.getByRole("button", { name: "Làm mới danh sách", exact: true });
      await expect(refresh).toBeEnabled(); await refresh.click();
      await expect(page.locator(".live-workspace .status-badge")).toHaveText(label);
      samples.push(...await measureNormalTextContrast(page, [".live-workspace .status-badge"]));
      const open = page.getByRole("button", { name: `Xem ${document.fileName}`, exact: true });
      await open.click();
      const dialog = page.getByRole("dialog", { name: "Chi tiết tài liệu", exact: true });
      await expect(dialog.getByText(rawStatus, { exact: true })).toBeVisible();
      await expect(dialog.locator(".status-badge")).toHaveText(label);
      samples.push(...await measureNormalTextContrast(page, [".live-detail .status-badge"]));
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (status === "failed") await page.screenshot({ path: testInfo.outputPath(`status-contrast-${width}.png`), fullPage: true });
      await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0); await expect(open).toBeFocused();
    }
    await page.getByRole("searchbox").fill("no results"); await page.getByRole("searchbox").press("Enter");
    await expect(page.getByText("Không tìm thấy tài liệu", { exact: true })).toBeVisible();
    samples.push(...await measureNormalTextContrast(page, [".live-workspace .empty-state p", ".live-workspace .pagination > span"]));
    await testInfo.attach("workspace-list-text-contrast", { body: JSON.stringify(samples, null, 2), contentType: "application/json" });
    expect(samples).toHaveLength(19);
    expect(samples.filter(sample => sample.ratio < 4.5), "Normal-size list and status text must have contrast >=4.5:1").toEqual([]);
    expect(samples.filter(sample => parseFloat(sample.fontSize) < 12), "List metadata and pagination must remain readable").toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`empty-contrast-${width}.png`), fullPage: true });
  });
}
