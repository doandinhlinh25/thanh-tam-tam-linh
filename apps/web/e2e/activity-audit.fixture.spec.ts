import { expect, test } from "@playwright/test";
import { account } from "../src/test/authFixtures";
import { coursePage, shared, tenant, tenantId, tenantPage } from "../src/test/workspaceFixtures";
import {
  activityEventLegacyV1,
  activityEventV2,
  activityList,
  eventIdV2,
  reportingError,
  reportingSuccess,
} from "../src/test/activityAuditFixtures";

test("Owner searches activity log, opens event detail drawer, and handles CSV export + 413 EXPORT_TOO_LARGE", async ({ page }) => {
  await page.route("**/api/v1/**", async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/auth/me")) {
      return route.fulfill({ json: { code: "success", account } });
    }
    if (url.pathname.endsWith("/auth/csrf")) {
      return route.fulfill({ json: { code: "success", csrfToken: "fixture-csrf" } });
    }
    if (url.pathname === "/api/v1/tenants") {
      return route.fulfill({ json: shared(tenantPage([{ ...tenant, role: "tenant_owner" }])) });
    }
    if (url.pathname.endsWith("/courses")) {
      return route.fulfill({ json: shared(coursePage()) });
    }
    if (url.pathname.endsWith("/activity")) {
      expect(route.request().headers()["x-tenant-id"]).toBe(tenantId);
      const q = url.searchParams.get("q");
      const items = q === "tenant_write" ? [activityEventLegacyV1] : [activityEventV2, activityEventLegacyV1];
      return route.fulfill({ json: reportingSuccess(activityList({ items, total: items.length })) });
    }
    if (url.pathname.endsWith(`/activity/${eventIdV2}`)) {
      expect(url.search).toBe("");
      return route.fulfill({ json: reportingSuccess(activityEventV2) });
    }
    if (url.pathname.endsWith("/activity/export")) {
      expect(url.searchParams.get("page")).toBeNull();
      expect(url.searchParams.get("pageSize")).toBeNull();
      if (url.searchParams.get("format") === "json") {
        return route.fulfill({ status: 413, json: reportingError("EXPORT_TOO_LARGE", "Too large") });
      }
      return route.fulfill({
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="activity-${tenantId}.csv"`,
        },
        body: "\uFEFFid,action\n1,course:update\n",
      });
    }
    return route.abort();
  });

  await page.goto("/account");
  await page.getByRole("link", { name: "Nhật ký hoạt động" }).click();
  await page.locator("#live-tenant").selectOption(tenantId);

  await expect(page.locator("tbody").getByText("course:update")).toBeVisible();
  await expect(page.getByText(/Phạm vi nhật ký:/)).toBeVisible();

  // Open detail drawer and close with Escape
  await page.getByRole("button", { name: "Chi tiết" }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByText(eventIdV2)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Trigger CSV download and JSON 413 EXPORT_TOO_LARGE
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Xuất CSV" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(`activity-${tenantId}.csv`);

  await page.getByRole("button", { name: "Xuất JSON" }).click();
  await expect(page.getByText(/Tệp xuất vượt quá giới hạn/)).toBeVisible();
});

test("Lecturer does not see activity audit tab and sees 403 ACCESS_DENIED on direct navigation", async ({ page }) => {
  await page.route("**/api/v1/**", async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/auth/me")) {
      return route.fulfill({ json: { code: "success", account } });
    }
    if (url.pathname.endsWith("/auth/csrf")) {
      return route.fulfill({ json: { code: "success", csrfToken: "fixture-csrf" } });
    }
    if (url.pathname === "/api/v1/tenants") {
      return route.fulfill({ json: shared(tenantPage([{ ...tenant, role: "lecturer" }])) });
    }
    if (url.pathname.endsWith("/courses")) {
      return route.fulfill({ json: shared(coursePage()) });
    }
    if (url.pathname.endsWith("/activity")) {
      return route.fulfill({ status: 403, json: reportingError("ACCESS_DENIED", "Forbidden") });
    }
    return route.abort();
  });

  await page.goto("/workspace/activity");
  await page.locator("#live-tenant").selectOption(tenantId);

  await expect(page.getByText(/Chỉ Chủ sở hữu và Quản trị viên tổ chức/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Nhật ký hoạt động" })).toHaveCount(0);
});
