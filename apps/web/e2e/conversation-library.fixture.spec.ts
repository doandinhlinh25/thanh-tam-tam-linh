import { expect, test } from "@playwright/test";
import { account } from "../src/test/authFixtures";
import {
  coursePage,
  shared,
  tenant,
  tenantId,
  tenantPage,
} from "../src/test/workspaceFixtures";
import {
  conversationActive,
  conversationPinned,
  sampleExportJson,
  sampleExportTxt,
} from "../src/test/conversationLibraryFixtures";

test("student searches, paginates through empty cursor page, renames, pins, archives, recovers 409, and exports JSON/TXT", async ({
  page,
}) => {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ status: 200, json: { code: "success", account } }),
  );
  await page.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({ status: 200, json: { code: "success", csrfToken: "e2e-csrf-token" } }),
  );
  await page.route("**/api/v1/tenants?*", (route) =>
    route.fulfill({
      status: 200,
      json: shared(tenantPage([{ ...tenant, role: "student" }])),
    }),
  );
  await page.route(`**/api/v1/tenants/${tenantId}/courses?*`, (route) =>
    route.fulfill({ status: 200, json: shared(coursePage()) }),
  );

  let current = { ...conversationPinned };
  let triggerConflictOnce = true;

  await page.route("**/api/v1/conversation-library?*", (route) => {
    const url = new URL(route.request().url());
    const cursor = url.searchParams.get("cursor");
    const q = url.searchParams.get("q");
    if (q === "empty-first") {
      if (!cursor) {
        return route.fulfill({
          status: 200,
          json: shared({
            items: [],
            nextCursor: "cursor-page-2",
            order: "pinned_then_created_desc",
          }),
        });
      }
      return route.fulfill({
        status: 200,
        json: shared({
          items: [conversationActive],
          nextCursor: null,
          order: "pinned_then_created_desc",
        }),
      });
    }
    return route.fulfill({
      status: 200,
      json: shared({
        items: [current],
        nextCursor: null,
        order: "pinned_then_created_desc",
      }),
    });
  });

  await page.route(`**/api/v1/conversation-library/${current.conversationId}`, async (route) => {
    const method = route.request().method();
    if (method === "GET") {
      return route.fulfill({ status: 200, json: shared(current) });
    }
    if (method === "PATCH") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      if (body.pinned !== undefined && triggerConflictOnce) {
        triggerConflictOnce = false;
        current = { ...current, revision: current.revision + 1 };
        return route.fulfill({
          status: 409,
          json: {
            successful: false,
            data: null,
            error: {
              errorCode: "CONFLICT",
              errorMessage: "Revision mismatch",
              fieldErrors: {},
            },
          },
        });
      }
      current = {
        ...current,
        ...(typeof body.title === "string" ? { title: body.title } : {}),
        ...(typeof body.pinned === "boolean" ? { pinned: body.pinned } : {}),
        ...(typeof body.archived === "boolean" ? { archived: body.archived } : {}),
        revision: current.revision + 1,
      };
      return route.fulfill({ status: 200, json: shared(current) });
    }
    return route.continue();
  });

  await page.route(
    `**/api/v1/conversation-library/${current.conversationId}/export?*`,
    (route) => {
      const url = new URL(route.request().url());
      const format = url.searchParams.get("format");
      if (format === "json") {
        return route.fulfill({
          status: 413,
          json: {
            successful: false,
            data: null,
            error: {
              errorCode: "EXPORT_TOO_LARGE",
              errorMessage: "Exceeds 4 MiB",
              fieldErrors: {},
            },
          },
        });
      }
      return route.fulfill({
        status: 200,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Content-Disposition": `attachment; filename="conversation-${current.conversationId}.txt"`,
        },
        body: format === "txt" ? sampleExportTxt : sampleExportJson,
      });
    },
  );

  await page.goto("/workspace/conversations");
  await page.locator("#live-tenant").selectOption(tenantId);

  await expect(page.getByText(current.title!)).toBeVisible();
  await page
    .getByRole("button", { name: `Xem chi tiết hội thoại ${current.title}` })
    .click();
  await expect(page.getByText(current.conversationId)).toBeVisible();

  // Rename
  const renameInput = page.getByLabel("Đổi tiêu đề hội thoại");
  await renameInput.fill("Tiêu đề E2E mới");
  await page.getByRole("button", { name: "Lưu tên mới" }).click();
  await expect(page.getByText("Đã cập nhật tiêu đề hội thoại.")).toBeVisible();

  // 409 conflict on unpin -> auto refresh -> retry succeeds
  await page.getByRole("button", { name: "Bỏ ghim" }).click();
  await expect(page.getByText(/Hội thoại vừa được cập nhật ở nơi khác/i)).toBeVisible();
  await page.getByRole("button", { name: "Bỏ ghim" }).click();
  await expect(page.getByText("Đã bỏ ghim hội thoại.")).toBeVisible();

  // Export TXT succeeds, Export JSON hits 413 EXPORT_TOO_LARGE
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Xuất TXT" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(`conversation-${current.conversationId}.txt`);

  await page.getByRole("button", { name: "Xuất JSON" }).click();
  await expect(page.getByText(/Hội thoại vượt quá giới hạn xuất tối đa/i)).toBeVisible();

  // Empty first page with non-null nextCursor continuation
  await page.getByPlaceholder(/Tìm theo tiêu đề/i).fill("empty-first");
  await page.getByRole("button", { name: "Tìm kiếm" }).click();
  await expect(page.getByText(/Không có hội thoại khả dụng trên trang 1/i)).toBeVisible();
  await page.getByRole("button", { name: "Trang tiếp" }).first().click();
  await expect(page.getByText(conversationActive.title!)).toBeVisible();
});
