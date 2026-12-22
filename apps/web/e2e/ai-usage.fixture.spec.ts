import { expect, test } from "@playwright/test";
import { account } from "../src/test/authFixtures";
import { courseId, coursePage, failure, shared, tenant, tenantId, tenantPage } from "../src/test/workspaceFixtures";

function makeReport(overrides: Record<string, unknown> = {}) {
  return {
    tenantId,
    from: "2026-12-14",
    to: "2026-12-21",
    timezone: "UTC",
    groupBy: "day",
    totals: {
      requestCount: 18,
      llmCallCount: 15,
      promptTokens: 3200,
      completionTokens: 980,
      totalTokens: 4180,
      invalidTokenRecordCount: 1,
      modelUnavailableRequests: 2,
    },
    items: [
      {
        day: "2026-12-20",
        courseId: null,
        courseName: null,
        model: null,
        requestCount: 18,
        llmCallCount: 15,
        promptTokens: 3200,
        completionTokens: 980,
        totalTokens: 4180,
        invalidTokenRecordCount: 1,
        modelUnavailableRequests: 2,
      },
    ],
    page: 1,
    pageSize: 20,
    totalGroups: 1,
    totalPages: 1,
    asOf: "2026-12-20T06:00:00Z",
    scopeFingerprint: "fp-e2e",
    quota: {
      scope: "tenant",
      day: "2026-12-20",
      resetAt: "2026-12-21T00:00:00Z",
      chatRuntime: { enabled: false, limit: null, used: 15, remaining: null, source: "chat.model_usage" },
      tenantReservations: { day: "2026-12-20", limit: 0, consumed: 0, remaining: 0, source: "tenant.chat_quota_daily", timezone: "Asia/Ho_Chi_Minh", resetAt: "2026-12-20T17:00:00Z", asOf: "2026-12-20T06:00:00Z" },
      perCourseOrModelLimits: false,
      historicalLimitSnapshots: false,
    },
    quotaVisibility: "tenant_managers_only",
    coverage: "persisted_course_chat_responses",
    ...overrides,
  };
}

test("Owner views dual-ledger quota, filters by day-course-model, and recovers from 409 SCOPE_CHANGED", async ({ page }) => {
  let returnedConflict = false;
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
    if (url.pathname.endsWith("/ai-usage")) {
      expect(route.request().headers()["x-tenant-id"]).toBe(tenantId);
      const groupBy = url.searchParams.get("groupBy") ?? "day";
      if (groupBy === "day-course-model" && !returnedConflict) {
        returnedConflict = true;
        return route.fulfill({ status: 409, json: failure("SCOPE_CHANGED") });
      }
      return route.fulfill({
        json: shared(
          makeReport({
            groupBy,
            items: [
              {
                day: "2026-12-20",
                courseId: groupBy === "day" ? null : courseId,
                courseName: groupBy === "day" ? null : "Triết học cơ bản",
                model: null,
                requestCount: 18,
                llmCallCount: 15,
                promptTokens: 3200,
                completionTokens: 980,
                totalTokens: 4180,
                invalidTokenRecordCount: 1,
                modelUnavailableRequests: 2,
              },
            ],
          }),
        ),
      });
    }
    return route.abort();
  });

  await page.goto("/account");
  await page.getByRole("link", { name: "Báo cáo AI" }).click();
  await page.locator("#live-tenant").selectOption(tenantId);

  await expect(page.getByText("Chat runtime quota")).toBeVisible();
  await expect(page.getByText("Tenant reservation quota")).toBeVisible();
  await expect(page.getByText("Không giới hạn (đã tắt)")).toBeVisible();
  await expect(page.getByText(/Có 1 bản ghi thiếu hoặc có giá trị token không hợp lệ/)).toBeVisible();

  // Trigger 409 SCOPE_CHANGED on filter apply, then recover via retry
  await page.getByLabel("Nhóm theo").selectOption("day-course-model");
  await page.getByRole("button", { name: "Áp dụng bộ lọc" }).click();
  await expect(page.getByText(/Phạm vi quyền báo cáo hoặc ngày UTC vừa thay đổi/)).toBeVisible();
  await expect(page.getByText("Chat runtime quota")).toHaveCount(0);

  await page.getByRole("button", { name: "Tải lại báo cáo" }).click();
  await expect(page.getByText("Triết học cơ bản").last()).toBeVisible();
  await expect(page.getByText("Không rõ model")).toBeVisible();
});

test("Lecturer sees scoped course usage without tenant-wide quota cards", async ({ page }) => {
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
    if (url.pathname.endsWith("/ai-usage")) {
      return route.fulfill({ json: shared(makeReport({ quota: null })) });
    }
    return route.abort();
  });

  await page.goto("/workspace/ai-usage");
  await page.locator("#live-tenant").selectOption(tenantId);

  await expect(page.getByText(/Báo cáo chỉ bao gồm các môn học bạn được phân công/)).toBeVisible();
  await expect(page.getByText("Chat runtime quota")).toHaveCount(0);
  await expect(page.getByText("Tenant reservation quota")).toHaveCount(0);
});
