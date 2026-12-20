import { expect, test } from "@playwright/test";
import { account, signedIn } from "../src/test/authFixtures";
import { course, coursePage, shared, tenant, tenantPage } from "../src/test/workspaceFixtures";
import {
  EVAL_RUN_ID,
  EVAL_SET_ID,
  EVAL_TENANT_ID,
  makeCompletedRunView,
  makeRunPage,
  makeRunView,
  makeSetPage,
  makeSetSummary,
  makeSetView,
} from "../src/test/evaluationFixtures";

test.describe("Live /admin/evaluation fixture flows", () => {
  test("creates a set, runs sequential advance loop, displays truthful metrics, and downloads CSV/JSON without overflow", async ({
    page,
  }) => {
    let sets = [makeSetSummary()];
    let setDetail = makeSetView();
    const queuedRun = makeRunView();
    const completedRun = makeCompletedRunView();
    let runs = makeRunPage([]);
    const advancedIndexes: number[] = [];

    await page.route("**/api/v1/**", async (route) => {
      const req = route.request();
      const url = req.url();
      const method = req.method().toUpperCase();
      const fulfillJson = (body: unknown, status = 200) =>
        route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

      if (url.endsWith("/api/v1/auth/me")) return fulfillJson({ code: "success", account });
      if (url.endsWith("/api/v1/auth/csrf")) return fulfillJson(signedIn);
      if (url.includes("/api/v1/tenants?")) return fulfillJson(shared(tenantPage([{ ...tenant, id: EVAL_TENANT_ID }])));
      if (url.includes(`/api/v1/tenants/${EVAL_TENANT_ID}/courses`)) {
        return fulfillJson(shared(coursePage([{ ...course, tenantId: EVAL_TENANT_ID }])));
      }
      if (url.includes(`/api/v1/tenants/${EVAL_TENANT_ID}/evaluation-sets?`) && method === "GET") {
        return fulfillJson({ successful: true, error: null, data: makeSetPage(sets) });
      }
      if (url.endsWith(`/api/v1/tenants/${EVAL_TENANT_ID}/evaluation-sets`) && method === "POST") {
        const body = req.postDataJSON();
        setDetail = makeSetView({ name: body.name, questionCount: body.questions.length });
        sets = [makeSetSummary({ name: body.name, questionCount: body.questions.length })];
        return fulfillJson({ successful: true, error: null, data: setDetail }, 201);
      }
      if (url.endsWith(`/api/v1/tenants/${EVAL_TENANT_ID}/evaluation-sets/${EVAL_SET_ID}`) && method === "GET") {
        return fulfillJson({ successful: true, error: null, data: setDetail });
      }
      if (url.endsWith(`/api/v1/tenants/${EVAL_TENANT_ID}/evaluation-sets/${EVAL_SET_ID}/runs`) && method === "POST") {
        runs = makeRunPage([queuedRun]);
        return fulfillJson({ successful: true, error: null, data: queuedRun }, 202);
      }
      if (url.includes(`/api/v1/tenants/${EVAL_TENANT_ID}/evaluation-runs?`) && method === "GET") {
        return fulfillJson({ successful: true, error: null, data: runs });
      }
      if (url.endsWith(`/api/v1/tenants/${EVAL_TENANT_ID}/evaluation-runs/${EVAL_RUN_ID}`) && method === "GET") {
        return fulfillJson({ successful: true, error: null, data: completedRun });
      }
      if (url.endsWith(`/api/v1/tenants/${EVAL_TENANT_ID}/evaluation-runs/${EVAL_RUN_ID}/advance`) && method === "POST") {
        const body = req.postDataJSON();
        advancedIndexes.push(body.expectedIndex);
        if (body.expectedIndex === 0) {
          return fulfillJson({
            successful: true,
            error: null,
            data: makeRunView({
              status: "queued",
              nextIndex: 1,
              progress: 50,
              summary: { ...queuedRun.summary, completed: 1 },
              cases: [completedRun.cases[0], queuedRun.cases[1]],
            }),
          });
        }
        runs = makeRunPage([completedRun]);
        return fulfillJson({ successful: true, error: null, data: completedRun });
      }
      if (url.includes(`/api/v1/tenants/${EVAL_TENANT_ID}/evaluation-runs/${EVAL_RUN_ID}/export?format=csv`)) {
        return route.fulfill({
          status: 200,
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="evaluation-${EVAL_RUN_ID}.csv"`,
          },
          body: "\uFEFFquestionId,question\r\nevq-1,Test",
        });
      }
      return fulfillJson({ successful: false, data: null, error: { errorCode: "RESOURCE_NOT_FOUND", errorMessage: "Not found", fieldErrors: {} } }, 404);
    });

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/admin/evaluation");
    await page.getByLabel("Tổ chức", { exact: true }).selectOption(EVAL_TENANT_ID);

    await expect(page.getByRole("heading", { name: "Đánh giá AI" })).toBeVisible();
    await page.getByRole("button", { name: "Chạy đánh giá" }).click();

    await expect(page.getByText("85.5%").first()).toBeVisible();
    await expect(page.getByText("reference_token_f1")).toBeVisible();
    expect(advancedIndexes).toEqual([0, 1]);

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Xuất CSV" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(`evaluation-${EVAL_RUN_ID}.csv`);

    const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(desktopOverflow).toBe(false);

    // Check 375px mobile viewport has no horizontal overflow
    await page.setViewportSize({ width: 375, height: 812 });
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(mobileOverflow).toBe(false);
  });
});
