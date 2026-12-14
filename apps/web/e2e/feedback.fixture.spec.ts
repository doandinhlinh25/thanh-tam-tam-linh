import { test, expect, type Page } from "@playwright/test";
import { account } from "../src/test/authFixtures";
import { coursePage, failure, shared, tenant, tenantId, tenantPage } from "../src/test/workspaceFixtures";
import { emptyReviews, history, review, reviewPage, saved, thread, turn } from "../src/test/feedbackFixtures";
import { measureNormalTextContrast } from "./helpers/textContrast";

// Browser behavior with intercepted synthetic responses. Server authorization is checked separately.
async function workspace(page: Page, role: string, limited: "list" | "detail" | "" = "") {
  const state = { posts: [] as unknown[], lists: 0, details: 0, revoked: false, error: 0, unexpected: [] as string[],
    limited, limitBody: failure("RETRY_RATE_LIMITED") as unknown,
    waitForWrite: undefined as Promise<void> | undefined, waitForDetail: undefined as Promise<void> | undefined };
  await page.route("**/api/v1/**", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.slice("/api/v1".length);
    const respond = (data: unknown) => route.fulfill({ json: shared(data) });
    const limit = () => route.fulfill({ status: 429, headers: { "Retry-After": "15" }, json: state.limitBody });
    expect(url.origin).toBe("http://127.0.0.1:4175");
    if (path === "/auth/me") return route.fulfill({ json: { code: "success", account } });
    if (path === "/auth/csrf") return route.fulfill({ json: { code: "success", csrfToken: "synthetic-csrf" } });
    if (path === "/tenants") return respond(tenantPage([{ ...tenant, role }]));
    if (path.endsWith("/courses")) return respond(coursePage());
    expect(request.headers()["x-tenant-id"]).toBe(tenantId);
    if (role === "student") {
      const other = { ...thread, conversation_id: "another", title: "Hội thoại khác" };
      if (path === "/conversations") return respond({ items: [thread, other], next_cursor: null });
      if (path === "/conversations/thread") return respond({ ...history, next_cursor: "more" });
      if (path === "/conversations/another") return respond({ ...history, ...other,
        messages: history.messages.map(item => ({ ...item, message_id: "other-" + item.message_id })) });
      if (path === "/messages/answer/feedback") {
        expect(request.method()).toBe("POST");
        expect(request.headers()["x-csrf-token"]).toBe("synthetic-csrf");
        state.posts.push(request.postDataJSON());
        if (state.waitForWrite) await state.waitForWrite;
        if (state.error === 429) return limit();
        if (state.error) return route.fulfill({ status: state.error, json: failure("VALIDATION_ERROR") });
        return respond({ ...saved, rating: request.postDataJSON().rating });
      }
    } else {
      if (path.endsWith("/feedback")) {
        state.lists++;
        if (state.limited === "list" && !url.searchParams.has("q")) return limit();
        return respond(state.revoked ? emptyReviews : reviewPage);
      }
      if (path.endsWith("/feedback/feedback-1")) {
        state.details++;
        if (state.limited === "detail") return limit();
        if (state.waitForDetail) await state.waitForDetail;
        if (state.revoked) return route.fulfill({ status: 404, json: failure("RESOURCE_NOT_FOUND") });
        return respond({ ...review, question: "Q".repeat(8000), answer: "A".repeat(16000), comment: "<em>Văn bản</em>" });
      }
    }
    state.unexpected.push(path); return route.abort();
  });
  await page.goto("/workspace/feedback");
  await page.getByLabel("Tổ chức", { exact: true }).selectOption(tenantId);
  if (role === "student") await page.getByLabel("Hội thoại", { exact: true }).selectOption(turn.conversationId);
  return state;
}
async function checkLayout(page: Page, selector: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const ratios = await measureNormalTextContrast(page, [selector]);
  expect(ratios.length).toBeGreaterThan(0);
  for (const item of ratios) expect(item.ratio, selector).toBeGreaterThanOrEqual(4.5);
}
for (const width of [390, 768, 1440]) {
  test("direct saves ignore the second click even after fast success at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const state = await workspace(page, "student");
    await page.getByLabel("Tích cực").check();
    const rating = page.getByRole("button", { name: "Chỉ lưu đánh giá" });
    await rating.dblclick({ delay: 90 });
    await expect(page.getByRole("status")).toContainText("Đã lưu đánh giá");
    // Scrolling to the pending status can put the pagination button under the second click.
    await privateButton(page).evaluate(button => button.scrollIntoView({ block: "end" }));
    const scroll = await page.evaluate(() => window.scrollY);
    await privateButton(page).dblclick({ delay: 90 });
    await expect(page.getByRole("status")).toContainText("Đã lưu riêng tư");
    expect(await page.evaluate(() => window.scrollY)).toBe(scroll);
    expect(state.posts).toEqual([{ rating: "positive" }, { rating: "positive", shareForReview: false }]);
    expect(state.unexpected).toEqual([]);
  });

  test("direct saves restore keyboard focus without stealing it at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const state = await workspace(page, "student");
    const rating = page.getByRole("button", { name: "Chỉ lưu đánh giá" });
    const select = page.getByLabel("Hội thoại", { exact: true });
    await page.getByLabel("Tích cực").check();
    for (const [action, move] of [[rating, false], [privateButton(page), false], [rating, true]] as const) {
      let release!: () => void;
      state.waitForWrite = new Promise(resolve => { release = resolve; });
      try {
        await action.press("Enter");
        await expect(page.getByText("Đang lưu phản hồi…")).toBeFocused();
        if (move) await select.focus();
      } finally { release(); }
      await expect(page.getByRole("status")).toContainText("Đã lưu");
      await expect(move ? select : action).toBeFocused();
    }
    expect(state.posts).toEqual([{ rating: "positive" }, { rating: "positive", shareForReview: false }, { rating: "positive" }]);
    expect(state.unexpected).toEqual([]);
  });

  test("student uses three distinct intents at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const state = await workspace(page, "student");
    const form = page.getByRole("form", { name: "Phản hồi cho câu trả lời" });
    await form.getByLabel("Tích cực").check();
    await checkLayout(page, ".feedback-thread small");
    await form.getByRole("button", { name: "Chỉ lưu đánh giá" }).click();
    await expect(form.getByRole("status")).toContainText("Đã lưu đánh giá");
    await form.getByRole("textbox").fill("Nhận xét mẫu");
    const preview = form.getByRole("button", { name: "Xem lại và chia sẻ" });
    await preview.click(); const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(review.question);
    await expect(dialog).toContainText("Nhận xét mẫu");
    await page.keyboard.press("Escape"); await expect(preview).toBeFocused();
    expect(state.posts).toEqual([{ rating: "positive" }]);
    await page.keyboard.press("Enter");
    await expect(dialog.getByRole("button", { name: "Đóng hộp thoại" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "Hủy", exact: true })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveCount(0);
    await expect(preview).toBeFocused();
    await expect(form.getByRole("textbox")).toHaveValue("Nhận xét mẫu");
    expect(state.posts).toEqual([{ rating: "positive" }]);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab"); await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "Đồng ý chia sẻ" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(form.getByRole("status")).toContainText("Đã ghi nhận");
    await expect(preview).toBeFocused();
    await expect(preview).toHaveAccessibleDescription("Đã ghi nhận yêu cầu chia sẻ phản hồi mẫu.");
    await form.getByRole("button", { name: "Lưu riêng tư và rút chia sẻ nếu có", exact: true }).click();
    await expect(form.getByRole("status")).toContainText("Đã lưu riêng tư");
    await expect(preview).toHaveAccessibleDescription("");
    expect(state.posts).toEqual([{ rating: "positive" }, { rating: "positive", comment: "Nhận xét mẫu", shareForReview: true }, { rating: "positive", shareForReview: false }]);
    expect(state.unexpected).toEqual([]);
  });
  test("review rechecks withdrawn details at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const state = await workspace(page, width === 390 ? "tenant_admin" : width === 768 ? "tenant_owner" : "lecturer");
    const open = page.getByRole("button", { name: "Xem chi tiết" });
    await expect(open).toBeVisible(); await checkLayout(page, ".live-feedback .stat-label");
    await open.click(); const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("<em>Văn bản</em>");
    await expect(dialog.locator("em,a")).toHaveCount(0);
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.keyboard.press("Tab"); await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Escape"); await expect(open).toBeFocused();
    state.revoked = true; await open.click();
    await expect(dialog.getByRole("alert")).toContainText("Không tìm thấy");
    await expect(dialog).not.toContainText("Văn bản");
    await page.keyboard.press("Escape"); await expect(page.getByText("Chưa có phản hồi phù hợp")).toBeVisible();
    expect(state.details).toBe(2); expect(state.unexpected).toEqual([]);
  });
  test("closing a pending retry cannot restore a withdrawn row at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const state = await workspace(page, "lecturer");
    const open = page.getByRole("button", { name: "Xem chi tiết" });
    await expect(open).toBeVisible();
    const initialLists = state.lists;
    state.revoked = true;
    await open.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("alert")).toContainText("Không tìm thấy");
    let release!: () => void;
    state.waitForDetail = new Promise(resolve => { release = resolve; });
    try {
      await dialog.getByRole("button", { name: "Thử lại" }).click();
      await expect.poll(() => state.details).toBe(2);
      await expect(dialog.getByRole("status")).toContainText("Đang kiểm tra quyền xem");
      await expect(page.getByText(review.question, { exact: true })).toHaveCount(0);
      await expect(page.getByText("Tổng phản hồi")).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    } finally {
      release();
    }
    await expect(page.getByText("Chưa có phản hồi phù hợp")).toBeVisible();
    await expect(page.getByRole("searchbox", { name: "Tìm phản hồi" })).toBeFocused();
    await expect(page.getByText(review.question, { exact: true })).toHaveCount(0);
    expect(state.lists).toBe(initialLists + 1);
    expect(state.unexpected).toEqual([]);
  });
}
for (const [timezoneId, label, boundary] of [
  ["Asia/Ho_Chi_Minh", "Từ ngày", "0001-01-01"],
  ["America/Los_Angeles", "Đến ngày", "9999-12-31"],
]) {
  test.describe("review dates in " + timezoneId, () => {
    test.use({ timezoneId });
    test("prevents invalid local years and UTC overflow in " + label, async ({ page }) => {
      const errors: Error[] = [];
      page.on("pageerror", error => errors.push(error));
      const state = await workspace(page, "lecturer");
      await expect(page.getByText(review.question)).toBeVisible();
      const field = page.getByLabel(label, { exact: true });
      const apply = page.getByRole("button", { name: "Áp dụng" });
      for (const value of ["20266-12-13", boundary]) {
        await field.fill(value);
        await expect(apply).toBeDisabled();
        await expect(field).toHaveAccessibleDescription(/năm/i);
      }
      expect(state.lists).toBe(1);
      await field.fill("2026-12-13");
      await apply.click();
      await expect.poll(() => state.lists).toBe(2);
      expect(errors).toEqual([]);
    });
  });
}

for (const payload of ["complete", "missing fieldErrors"]) {
  test("a limited write keeps the draft without replay with payload " + payload, async ({ page }) => {
    const state = await workspace(page, "student"); state.error = 429;
    if (payload === "missing fieldErrors") state.limitBody = { successful: false, data: null,
      error: { errorCode: "RETRY_RATE_LIMITED", errorMessage: "Synthetic" } };
    await page.getByLabel("Tích cực").check();
    await page.getByRole("textbox").fill("Chưa lưu");
    const save = privateButton(page);
    await save.click(); await expect(page.getByRole("alert")).toContainText("Quá nhiều yêu cầu");
    await expect(save).toBeDisabled(); await expect(page.getByRole("textbox")).toHaveValue("Chưa lưu");
    expect(state.posts).toHaveLength(1);
    expect(state.unexpected).toEqual([]);
  });
}

const privateButton = (page: Page) => page.getByRole("button", { name: "Lưu riêng tư và rút chia sẻ nếu có" });
async function returnFromDemo(page: Page) {
  const origin = await page.evaluate(() => performance.timeOrigin);
  await page.getByRole("link", { name: "Tài khoản", exact: true }).click();
  await page.getByRole("link", { name: "Xem bản demo" }).click();
  await expect(page.getByText("TRẢI NGHIỆM NHANH", { exact: true })).toBeVisible();
  await page.goBack();
  await page.getByRole("link", { name: "Mở phản hồi" }).click();
  await page.getByLabel("Tổ chức", { exact: true }).selectOption(tenantId);
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(origin);
}

async function changeThreadAndReturn(page: Page) {
  const select = page.getByLabel("Hội thoại", { exact: true });
  await select.selectOption("another");
  await page.getByLabel("Tích cực").check();
  await expect(privateButton(page)).toBeEnabled();
  await select.selectOption(turn.conversationId);
  await expect(page.getByRole("button", { name: "Xem lại và chia sẻ" })).toBeVisible();
}

test("a pending share locks only that answer across navigation until a new explicit withdrawal", async ({ page }) => {
  const state = await workspace(page, "student");
  let release!: () => void;
  state.waitForWrite = new Promise(resolve => { release = resolve; });
  try {
    await page.getByLabel("Tích cực").check();
    await page.getByRole("button", { name: "Xem lại và chia sẻ" }).click();
    await page.getByRole("button", { name: "Đồng ý chia sẻ" }).click();
    await expect.poll(() => state.posts.length).toBe(1);
    await changeThreadAndReturn(page);
    await expect(page.getByText("Đang lưu phản hồi…")).toBeVisible();
    await expect(page.getByLabel("Tích cực")).toBeDisabled();
    await expect(privateButton(page)).toBeDisabled();
    await returnFromDemo(page);
    await changeThreadAndReturn(page);
    await expect(page.getByLabel("Tích cực")).toBeDisabled();
    await expect(privateButton(page)).toBeDisabled();
    expect(state.posts).toEqual([{ rating: "positive", shareForReview: true }]);
  } finally { release(); }
  await page.getByLabel("Chưa tốt").check();
  await expect(page.getByText(/Đã ghi nhận/)).toHaveCount(0);
  await privateButton(page).click();
  await expect(page.getByText(/Đã lưu riêng tư/)).toBeVisible();
  expect(state.posts).toEqual([{ rating: "positive", shareForReview: true }, { rating: "negative", shareForReview: false }]);
  expect(state.unexpected).toEqual([]);
});

test("a write cooldown survives remount and only an explicit click retries", async ({ page }) => {
  await page.clock.install();
  const state = await workspace(page, "student"); state.error = 429;
  await page.getByLabel("Tích cực").check();
  await privateButton(page).click();
  await expect(page.getByRole("alert")).toContainText("Quá nhiều");
  await changeThreadAndReturn(page);
  await page.getByLabel("Tích cực").check();
  await expect(privateButton(page)).toBeDisabled();
  await expect(page.getByRole("button", { name: "Chỉ lưu đánh giá" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Xem lại và chia sẻ" })).toBeDisabled();
  await returnFromDemo(page);
  await changeThreadAndReturn(page);
  await page.getByLabel("Tích cực").check();
  await page.clock.fastForward(10_000);
  await expect(privateButton(page)).toBeDisabled();
  await page.clock.fastForward(5_000);
  await expect(privateButton(page)).toBeEnabled();
  expect(state.posts).toHaveLength(1);
  state.error = 0; await privateButton(page).click();
  await expect(page.getByText(/Đã lưu riêng tư/)).toBeVisible();
  expect(state.posts).toHaveLength(2);
});

test("empty filters and returning to a limited list respect Retry-After", async ({ page }) => {
  await page.clock.install();
  const state = await workspace(page, "lecturer", "list");
  const retry = page.getByRole("button", { name: "Thử lại" });
  const apply = page.getByRole("button", { name: "Áp dụng" });
  await expect(retry).toBeDisabled();
  await apply.click();
  await expect(retry).toBeDisabled();
  expect(state.lists).toBe(1);
  await page.getByRole("searchbox", { name: "Tìm phản hồi" }).fill("Khóa");
  await apply.click();
  await expect(page.getByText(review.question)).toBeVisible();
  await page.getByRole("button", { name: "Xóa bộ lọc" }).click();
  await expect(retry).toBeDisabled();
  expect(state.lists).toBe(2);
  await returnFromDemo(page);
  await expect(retry).toBeDisabled();
  await page.clock.fastForward(10_000); await expect(retry).toBeDisabled();
  await page.clock.fastForward(5_000); await expect(retry).toBeEnabled();
  expect(state.lists).toBe(2);
  state.limited = ""; await retry.click();
  await expect(page.getByText(review.question)).toBeVisible();
  expect(state.lists).toBe(3);
});

test("reopening a limited detail waits for Retry-After and then reads fresh data", async ({ page }) => {
  await page.clock.install();
  const state = await workspace(page, "lecturer", "detail");
  const open = page.getByRole("button", { name: "Xem chi tiết" });
  const retry = page.getByRole("button", { name: "Thử lại" });
  await open.click(); await expect(retry).toBeDisabled();
  await page.keyboard.press("Escape");
  await open.click(); await expect(retry).toBeDisabled();
  await page.keyboard.press("Escape");
  expect(state.details).toBe(1);
  await returnFromDemo(page);
  await open.click(); await expect(retry).toBeDisabled();
  await page.clock.fastForward(10_000); await expect(retry).toBeDisabled();
  await page.clock.fastForward(5_000); await expect(retry).toBeEnabled();
  expect(state.details).toBe(1);
  state.limited = ""; await retry.click();
  await expect(page.getByRole("dialog")).toContainText("<em>Văn bản</em>");
  expect(state.details).toBe(2);
});

test("sharing preserves a deliberate focus change while waiting and focuses a rejection", async ({ page }) => {
  const state = await workspace(page, "student");
  const open = page.getByRole("button", { name: "Xem lại và chia sẻ" });
  const confirm = page.getByRole("button", { name: "Đồng ý chia sẻ" });
  const select = page.getByLabel("Hội thoại", { exact: true });
  await page.getByLabel("Tích cực").check();
  let release!: () => void;
  state.waitForWrite = new Promise(resolve => { release = resolve; });
  try {
    await open.click(); await confirm.click();
    await expect(page.getByText("Đang lưu phản hồi…")).toBeFocused();
    await select.focus();
  } finally { release(); }
  await expect(page.getByText(/Đã ghi nhận/)).toBeVisible();
  await expect(select).toBeFocused();
  state.error = 422;
  await page.getByRole("textbox").fill("Bản nháp");
  await open.click(); await confirm.click();
  await expect(page.getByRole("alert")).toBeFocused();
  await expect(page.getByRole("textbox")).toHaveValue("Bản nháp");
  expect(state.posts).toHaveLength(2);
});
