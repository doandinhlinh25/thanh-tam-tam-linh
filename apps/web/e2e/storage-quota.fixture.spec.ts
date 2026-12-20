import { test, expect, type Page } from "@playwright/test";
import { account } from "../src/test/authFixtures";
import {
  coursePage,
  dashboard,
  document as docFixture,
  failure,
  pageOf,
  secondTenantId,
  shared,
  storageUsage,
  storageUsageOverQuota,
  tenant,
  tenantId,
  tenantPage,
} from "../src/test/workspaceFixtures";

async function mountFixture(page: Page) {
  const control = {
    role: "tenant_owner" as "tenant_owner" | "tenant_admin" | "lecturer" | "student",
    storageStatus: 200,
    storageErrorCode: "STORAGE_POLICY_UNAVAILABLE",
    overQuota: false,
    storageRequests: [] as URL[],
    authReads: 0,
  };

  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (path.endsWith("/auth/me")) {
      control.authReads += 1;
      await route.fulfill({ json: { code: "success", account } });
      return;
    }
    if (path.endsWith("/auth/csrf")) {
      await route.fulfill({ json: { code: "success", csrfToken: "synthetic-csrf" } });
      return;
    }
    if (path === "/api/v1/tenants") {
      await route.fulfill({
        json: shared(tenantPage([
          { ...tenant, role: control.role },
          { ...tenant, id: secondTenantId, code: "TT2", name: "Tổ chức thứ hai", role: control.role },
        ])),
      });
      return;
    }
    if (path.endsWith("/courses")) {
      await route.fulfill({ json: shared(path.includes(secondTenantId) ? coursePage([]) : coursePage()) });
      return;
    }
    if (path.endsWith("/dashboard")) {
      await route.fulfill({ json: { code: "success", data: dashboard } });
      return;
    }
    if (path.endsWith("/documents")) {
      await route.fulfill({ json: shared(pageOf([docFixture], 1, 1)) });
      return;
    }
    if (path.endsWith("/storage")) {
      control.storageRequests.push(url);
      expect(request.headers()["x-tenant-id"]).toBe(path.includes(secondTenantId) ? secondTenantId : tenantId);
      expect(url.search).toBe("");
      if (control.storageStatus !== 200) {
        await route.fulfill({ status: control.storageStatus, json: failure(control.storageErrorCode) });
        return;
      }
      const payload = control.overQuota ? storageUsageOverQuota : storageUsage;
      await route.fulfill({ json: shared({ ...payload, tenantId: path.includes(secondTenantId) ? secondTenantId : tenantId }) });
      return;
    }
    throw new Error(`Unexpected public request: ${path}`);
  });

  return control;
}

for (const viewport of [{ width: 1280, height: 900 }, { width: 375, height: 812 }]) {
  test(`Owner/Admin sees storage quota card on Overview & Documents, over-quota alert, 503 non-logout retry, and no overflow at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const control = await mountFixture(page);

    await page.goto("/workspace/dashboard");
    await page.getByLabel("Tổ chức", { exact: true }).selectOption(tenantId);
    await expect(page.getByRole("region", { name: "Dung lượng lưu trữ tổ chức" })).toBeVisible();
    await expect(page.getByText("12 MB / 500 MB")).toBeVisible();
    await expect(page.getByRole("progressbar", { name: "Mức sử dụng dung lượng lưu trữ" })).toHaveAttribute("aria-valuenow", "2");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    // Navigate to Documents: card switches to compact variant without redundant unmount, then refresh loads over-quota state.
    control.overQuota = true;
    await page.getByRole("link", { name: "Tài liệu", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Tài liệu", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Làm mới", exact: true }).click();
    await expect(page.getByText("600 MB / 500 MB")).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("vượt hạn mức dung lượng");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    // 503 storage failure must keep session intact and allow retry.
    const authReadsBefore503 = control.authReads;
    control.storageStatus = 503;
    control.storageErrorCode = "STORAGE_POLICY_UNAVAILABLE";
    await page.getByRole("button", { name: "Làm mới", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("tạm thời chưa khả dụng");
    expect(control.authReads).toBe(authReadsBefore503);
    expect(page.url()).toContain("/workspace/documents");
    control.storageStatus = 200;
    control.overQuota = false;
    await page.getByRole("button", { name: "Thử lại", exact: true }).click();
    await expect(page.getByText("12 MB / 500 MB")).toBeVisible();

    expect(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }))).toEqual({ local: 0, session: 0 });
  });
}

test("Lecturer does not see storage quota card and triggers 0 /storage requests", async ({ page }) => {
  const control = await mountFixture(page);
  control.role = "lecturer";

  await page.goto("/workspace/dashboard");
  await page.getByLabel("Tổ chức", { exact: true }).selectOption(tenantId);
  await expect(page.getByRole("heading", { name: "Tổng quan", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Dung lượng lưu trữ tổ chức" })).toHaveCount(0);
  expect(control.storageRequests).toHaveLength(0);
});
