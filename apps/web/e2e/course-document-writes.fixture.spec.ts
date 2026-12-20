import { test, expect, type Page } from "@playwright/test";
import { account } from "../src/test/authFixtures";
import {
  courseId,
  coursePage,
  dashboard,
  document as queuedDoc,
  failedRetryable,
  failedRetryableProcessing,
  failure,
  pageOf,
  processing,
  reprocessAttempt,
  shared,
  tenant,
  tenantId,
  tenantPage,
  uploadedCourseDocument,
} from "../src/test/workspaceFixtures";

async function setupFixture(page: Page) {
  const state = {
    doc: failedRetryable,
    processingState: failedRetryableProcessing as typeof processing | typeof failedRetryableProcessing,
    uploadStatus: 202,
    uploadErrorBody: null as unknown,
    reprocessStatus: 202,
    reprocessErrorBody: null as unknown,
    uploadRequests: [] as { headers: Record<string, string>; method: string }[],
    reprocessRequests: [] as { headers: Record<string, string>; body: string | null }[],
  };

  await page.route("**/api/v1/**", async route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();

    if (path.endsWith("/auth/me")) {
      await route.fulfill({ json: { code: "success", account } });
      return;
    }
    if (path.endsWith("/auth/csrf")) {
      await route.fulfill({ json: { code: "success", csrfToken: "e2e-csrf-token" } });
      return;
    }
    if (path === "/api/v1/tenants") {
      await route.fulfill({ json: shared(tenantPage([tenant])) });
      return;
    }
    if (path.endsWith("/courses")) {
      await route.fulfill({ json: shared(coursePage()) });
      return;
    }
    if (path.endsWith("/dashboard")) {
      await route.fulfill({ json: { code: "success", data: dashboard } });
      return;
    }
    if (method === "POST" && path === `/api/v1/courses/${courseId}/documents`) {
      state.uploadRequests.push({ headers: req.headers(), method });
      if (state.uploadStatus !== 202) {
        await route.fulfill({ status: state.uploadStatus, json: state.uploadErrorBody });
        return;
      }
      await route.fulfill({ status: 202, json: shared(uploadedCourseDocument) });
      return;
    }
    if (method === "POST" && path === `/api/v1/courses/${courseId}/documents/${failedRetryable.id}/reprocess`) {
      state.reprocessRequests.push({ headers: req.headers(), body: req.postData() });
      if (state.reprocessStatus !== 202) {
        await route.fulfill({
          status: state.reprocessStatus,
          headers: state.reprocessStatus === 429 ? { "Retry-After": "60" } : {},
          json: state.reprocessErrorBody,
        });
        return;
      }
      state.doc = queuedDoc;
      state.processingState = { ...processing, document: queuedDoc };
      await route.fulfill({ status: 202, json: shared(reprocessAttempt) });
      return;
    }
    if (path.endsWith("/processing")) {
      await route.fulfill({ json: shared(state.processingState) });
      return;
    }
    if (path.includes(`/courses/${courseId}/documents/`)) {
      await route.fulfill({ json: shared(state.doc) });
      return;
    }
    if (path === `/api/v1/tenants/${tenantId}/documents`) {
      await route.fulfill({ json: shared(pageOf([state.doc])) });
      return;
    }
    throw new Error(`Unexpected E2E request: ${method} ${path}`);
  });

  return state;
}

test("uploads a valid course PDF (202 QUEUED), blocks invalid signature, and handles Kong 403 policy error", async ({ page }) => {
  const state = await setupFixture(page);
  await page.goto("/workspace/documents");
  await page.getByLabel("Tổ chức", { exact: true }).selectOption(tenantId);
  await expect(page.getByText(failedRetryable.fileName)).toBeVisible();

  await page.getByRole("button", { name: "Tải tài liệu lên" }).click();
  await page.getByLabel("Tệp PDF").setInputFiles({
    name: "not-pdf.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("plain text without magic header"),
  });
  await page.getByRole("button", { name: "Tải lên PDF" }).click();
  await expect(page.getByRole("alert")).toContainText("%PDF-");
  expect(state.uploadRequests).toHaveLength(0);

  state.uploadStatus = 403;
  state.uploadErrorBody = { message: "Origin is not allowed." };
  await page.getByLabel("Tệp PDF").setInputFiles({
    name: "Bài giảng 02.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.7\nhello world"),
  });
  await page.getByRole("button", { name: "Tải lên PDF" }).click();
  await expect(page.getByRole("alert")).toContainText("Origin");
  expect(state.uploadRequests).toHaveLength(1);
  expect(state.uploadRequests[0].headers["x-csrf-token"]).toBe("e2e-csrf-token");
  expect(state.uploadRequests[0].headers["x-tenant-id"]).toBeUndefined();
  expect(state.uploadRequests[0].headers["idempotency-key"]).toMatch(/^upload:/);

  state.uploadStatus = 202;
  await page.getByRole("button", { name: "Thử gửi lại" }).click();
  await expect(page.getByRole("status")).toContainText("QUEUED");
  expect(state.uploadRequests).toHaveLength(2);
  expect(state.uploadRequests[1].headers["idempotency-key"]).toBe(state.uploadRequests[0].headers["idempotency-key"]);
});

test("reprocesses an eligible failed document from DocumentDetails and refreshes status", async ({ page }) => {
  const state = await setupFixture(page);
  await page.goto("/workspace/documents");
  await page.getByLabel("Tổ chức", { exact: true }).selectOption(tenantId);
  await page.getByRole("button", { name: `Xem ${failedRetryable.fileName}` }).click();

  await expect(page.getByRole("button", { name: "Xử lý lại" })).toBeVisible();
  state.reprocessStatus = 429;
  state.reprocessErrorBody = failure("RETRY_RATE_LIMITED");
  await page.getByRole("button", { name: "Xử lý lại" }).click();
  await expect(page.getByText(/vượt giới hạn số lần xử lý lại/i)).toBeVisible();
  expect(state.reprocessRequests).toHaveLength(1);
  expect(state.reprocessRequests[0].headers["x-tenant-id"]).toBe(tenantId);
  expect(state.reprocessRequests[0].headers["x-csrf-token"]).toBe("e2e-csrf-token");
  expect(state.reprocessRequests[0].body).toBe("{}");

  // Re-open modal fresh to verify 202 reprocess transition
  await page.keyboard.press("Escape");
  state.reprocessStatus = 202;
  await page.getByRole("button", { name: `Xem ${failedRetryable.fileName}` }).click();
  await page.getByRole("button", { name: "Xử lý lại" }).click();
  await expect(page.getByRole("status")).toContainText("Đã xếp lịch xử lý lại tài liệu");
  await expect(page.getByText("Tự động cập nhật sau mỗi 5 giây.")).toBeVisible();
});
