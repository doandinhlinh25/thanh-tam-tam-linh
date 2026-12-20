import { expect, test, type Page } from "@playwright/test";

const USER_ID = "a".repeat(24);
const TENANT_ID = "b".repeat(24);
const COURSE_ID = "c".repeat(24);
const NOTIF_DOC_ID = "1".repeat(64);
const NOTIF_INVITE_ID = "2".repeat(64);

const account = {
  id: USER_ID,
  email: "learner@school.edu.vn",
  fullName: "Nguyễn Minh Tâm",
  platformRole: "user",
  isSuperAdmin: false,
  mfaEnabled: false,
};

function makeItems() {
  return [
    {
      id: NOTIF_INVITE_ID,
      type: "tenant.invitation",
      message: "Bạn nhận được lời mời tham gia Trường Thành Tâm.",
      tenantId: TENANT_ID,
      courseId: null,
      resourceId: "inv-001",
      occurredAt: "2026-12-19T09:30:00.000Z",
      createdAt: "2026-12-19T09:30:01.000Z",
      read: false,
      readAt: null,
    },
    {
      id: NOTIF_DOC_ID,
      type: "document.completed",
      message: "Tài liệu Nhập môn AI đã xử lý xong.",
      tenantId: TENANT_ID,
      courseId: COURSE_ID,
      resourceId: "doc-001",
      occurredAt: "2026-12-19T08:00:00.000Z",
      createdAt: "2026-12-19T08:00:02.000Z",
      read: true,
      readAt: "2026-12-19T08:15:00.000Z",
    },
  ];
}

async function mockAuthAndNotifications(page: Page) {
  const items = makeItems();
  const patchHeaders: string[] = [];
  let failNextListWith503 = false;

  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ code: "success", account }),
    }),
  );

  await page.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ code: "success", csrfToken: "csrf-e2e-token" }),
    }),
  );

  await page.route("**/api/v1/tenants?**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        successful: true,
        error: null,
        data: {
          tenants: [],
          pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
        },
      }),
    }),
  );

  await page.route("**/api/v1/notifications**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();

    if (method === "GET" && url.pathname === "/api/v1/notifications") {
      if (failNextListWith503) {
        failNextListWith503 = false;
        return route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            successful: false,
            data: null,
            error: {
              errorCode: "DEPENDENCY_UNAVAILABLE",
              errorMessage: "Dịch vụ phụ thuộc chưa sẵn sàng",
              fieldErrors: {},
            },
          }),
        });
      }
      const unreadOnly = url.searchParams.get("unreadOnly") === "true";
      const filtered = unreadOnly ? items.filter((i) => !i.read) : items;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "Cache-Control": "no-store" },
        body: JSON.stringify({
          successful: true,
          error: null,
          data: { items: filtered, nextCursor: null },
        }),
      });
    }

    const match = url.pathname.match(/^\/api\/v1\/notifications\/([a-f0-9]{64})$/);
    if (match) {
      const target = items.find((i) => i.id === match[1]);
      if (!target) {
        return route.fulfill({
          status: 404,
          contentType: "application/json",
          body: JSON.stringify({
            successful: false,
            data: null,
            error: {
              errorCode: "RESOURCE_NOT_FOUND",
              errorMessage: "Không tìm thấy thông báo",
              fieldErrors: {},
            },
          }),
        });
      }
      if (method === "GET") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ successful: true, error: null, data: target }),
        });
      }
      if (method === "PATCH") {
        const csrf = req.headers()["x-csrf-token"] ?? "";
        patchHeaders.push(csrf);
        const body = req.postDataJSON() as { read: boolean };
        target.read = body.read;
        target.readAt = body.read ? "2026-12-19T10:00:00.000Z" : null;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ successful: true, error: null, data: target }),
        });
      }
    }
    return route.fallback();
  });

  return {
    patchHeaders,
    trigger503Next: () => {
      failNextListWith503 = true;
    },
  };
}

for (const viewport of [
  { name: "1280px", width: 1280, height: 800 },
  { name: "375px", width: 375, height: 812 },
]) {
  test(`notifications bell, drawer, detail, CSRF toggle, /notifications page and 503 non-logout at ${viewport.name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const mock = await mockAuthAndNotifications(page);

    // 0-tenant invited user on /account sees bell + invitation alert
    await page.goto("/account");
    const bell = page.getByRole("button", { name: /Thông báo, 1 tin chưa đọc/i });
    await expect(bell).toBeVisible();

    await bell.click();
    const dialog = page.getByRole("dialog", { name: "Thông báo" });
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByText("Bạn nhận được lời mời tham gia Trường Thành Tâm."),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);

    // Expand detail via GET /{id}
    await dialog.getByRole("button", { name: "Chi tiết" }).first().click();
    await expect(dialog.getByText("inv-001")).toBeVisible();

    // Mark as read via PATCH /{id} with X-CSRF-Token
    await dialog.getByRole("button", { name: "Đánh dấu đã đọc" }).click();
    await expect(
      dialog.getByRole("button", { name: "Đánh dấu chưa đọc" }).first(),
    ).toBeVisible();
    expect(mock.patchHeaders).toEqual(["csrf-e2e-token"]);

    // Navigate to full /notifications page
    await dialog.getByRole("link", { name: "Xem tất cả" }).click();
    await expect(page).toHaveURL(/\/notifications$/);
    await expect(page.getByRole("heading", { name: "Hộp thông báo" })).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);

    // Verify 503 keeps session authenticated (non-logout) and recovers on retry
    mock.trigger503Next();
    await page.getByRole("button", { name: "Làm mới thông báo" }).click();
    await expect(page.getByRole("alert")).toContainText(/tạm thời chưa sẵn sàng/i);
    await expect(page).toHaveURL(/\/notifications$/);
    await page.getByRole("button", { name: "Thử lại" }).click();
    await expect(
      page.getByText("Tài liệu Nhập môn AI đã xử lý xong."),
    ).toBeVisible();

    // Verify bell also renders inside /workspace header
    await page.goto("/workspace");
    await expect(
      page.getByRole("button", { name: /Thông báo/i }),
    ).toBeVisible();

    // Verify 0px horizontal overflow
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}
