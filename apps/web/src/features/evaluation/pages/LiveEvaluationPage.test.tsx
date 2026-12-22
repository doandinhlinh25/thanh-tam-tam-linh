import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import App from "../../../app/App";
import { renderApp } from "../../../test/renderApp";
import { account, signedIn } from "../../../test/authFixtures";
import { course, coursePage, shared, tenant, tenantPage } from "../../../test/workspaceFixtures";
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
} from "../../../test/evaluationFixtures";

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function makeAuthTenantsCourses(role: "tenant_owner" | "tenant_admin" | "lecturer" | "student" = "tenant_admin") {
  return {
    me: { code: "success", account },
    csrf: signedIn,
    tenants: shared(tenantPage([{ ...tenant, id: EVAL_TENANT_ID, role }])),
    courses: shared(coursePage([{ ...course, tenantId: EVAL_TENANT_ID }])),
  };
}

describe("LiveEvaluationPage", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("keeps /admin/evaluation in Demo mode when VITE_EVALUATION_MANAGEMENT_ENABLED is false", async () => {
    vi.stubEnv("VITE_REAL_AUTH_ENABLED", "true");
    vi.stubEnv("VITE_EVALUATION_MANAGEMENT_ENABLED", "false");
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    renderApp(<App />, "/admin/evaluation");

    await waitFor(() => {
      expect(screen.getByText(/KHÔNG GIAN HỌC TẬP THÔNG MINH/i)).toBeInTheDocument();
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("redirects anonymous users to /login when live evaluation is enabled", async () => {
    vi.stubEnv("VITE_REAL_AUTH_ENABLED", "true");
    vi.stubEnv("VITE_EVALUATION_MANAGEMENT_ENABLED", "true");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      json({ code: "error", reasonCode: "SESSION_INVALID", message: "Unauthorized" }, 401),
    );

    renderApp(<App />, "/admin/evaluation");

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /Đăng nhập/i })).toBeInTheDocument();
    });
  });

  it("blocks student role with clear guidance and makes zero evaluation API calls", async () => {
    vi.stubEnv("VITE_REAL_AUTH_ENABLED", "true");
    vi.stubEnv("VITE_EVALUATION_MANAGEMENT_ENABLED", "true");
    const base = makeAuthTenantsCourses("student");
    const evalCalls: string[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/api/v1/auth/me")) return json(base.me);
      if (url.endsWith("/api/v1/auth/csrf")) return json(base.csrf);
      if (url.includes("/api/v1/tenants?")) return json(base.tenants);
      if (url.includes(`/api/v1/tenants/${EVAL_TENANT_ID}/courses`)) return json(base.courses);
      if (url.includes("evaluation-")) evalCalls.push(url);
      return json({ successful: false, data: null, error: { errorCode: "ACCESS_DENIED", errorMessage: "Denied", fieldErrors: {} } }, 403);
    });

    const { user } = renderApp(<App />, "/admin/evaluation");
    const tenantSelect = await screen.findByLabelText("Tổ chức");
    await user.selectOptions(tenantSelect, EVAL_TENANT_ID);

    expect(await screen.findByText(/Tài khoản sinh viên không có quyền quản lý hoặc chạy Đánh giá AI/i)).toBeInTheDocument();
    expect(evalCalls).toHaveLength(0);
  });

  it("supports Set CRUD, Start (202) + sequential advance loop, truthful null metrics, and CSV/JSON export", async () => {
    vi.stubEnv("VITE_REAL_AUTH_ENABLED", "true");
    vi.stubEnv("VITE_EVALUATION_MANAGEMENT_ENABLED", "true");
    const base = makeAuthTenantsCourses("tenant_admin");

    const set1 = makeSetView();
    let currentSets = [makeSetSummary()];
    let currentSetView = set1;
    const queuedRun = makeRunView();
    const step1Run = makeRunView({
      status: "queued",
      nextIndex: 1,
      progress: 50,
      summary: {
        ...queuedRun.summary,
        completed: 1,
        values: { recall: 100, answerQuality: 85.5, citationAccuracy: 100, refusalAccuracy: 100 },
        measured: { recall: 1, answerQuality: 1, citationAccuracy: 1, refusalAccuracy: 1 },
      },
      cases: [makeCompletedRunView().cases[0], queuedRun.cases[1]],
    });
    const completedRun = makeCompletedRunView();
    let advanceCalls: number[] = [];
    let currentRuns = makeRunPage([]);

    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:eval-test");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.endsWith("/api/v1/auth/me")) return json(base.me);
      if (url.endsWith("/api/v1/auth/csrf")) return json(base.csrf);
      if (url.includes("/api/v1/tenants?")) return json(base.tenants);
      if (url.includes(`/api/v1/tenants/${EVAL_TENANT_ID}/courses`)) return json(base.courses);

      if (url.includes(`/api/v1/tenants/${EVAL_TENANT_ID}/evaluation-sets?`) && method === "GET") {
        return json({ successful: true, error: null, data: makeSetPage(currentSets) });
      }
      if (url.endsWith(`/api/v1/tenants/${EVAL_TENANT_ID}/evaluation-sets`) && method === "POST") {
        const body = JSON.parse(String(init?.body));
        const created = makeSetView({ name: body.name, revision: 1, questionCount: body.questions.length });
        currentSets = [makeSetSummary({ name: created.name, questionCount: created.questionCount })];
        currentSetView = created;
        return json({ successful: true, error: null, data: created }, 201);
      }
      if (url.endsWith(`/api/v1/tenants/${EVAL_TENANT_ID}/evaluation-sets/${EVAL_SET_ID}`) && method === "GET") {
        return json({ successful: true, error: null, data: currentSetView });
      }
      if (url.endsWith(`/api/v1/tenants/${EVAL_TENANT_ID}/evaluation-sets/${EVAL_SET_ID}/runs`) && method === "POST") {
        currentRuns = makeRunPage([queuedRun]);
        return json({ successful: true, error: null, data: queuedRun }, 202);
      }
      if (url.includes(`/api/v1/tenants/${EVAL_TENANT_ID}/evaluation-runs?`) && method === "GET") {
        return json({ successful: true, error: null, data: currentRuns });
      }
      if (url.endsWith(`/api/v1/tenants/${EVAL_TENANT_ID}/evaluation-runs/${EVAL_RUN_ID}`) && method === "GET") {
        return json({ successful: true, error: null, data: completedRun });
      }
      if (url.endsWith(`/api/v1/tenants/${EVAL_TENANT_ID}/evaluation-runs/${EVAL_RUN_ID}/advance`) && method === "POST") {
        const body = JSON.parse(String(init?.body));
        advanceCalls.push(body.expectedIndex);
        if (body.expectedIndex === 0) return json({ successful: true, error: null, data: step1Run });
        currentRuns = makeRunPage([completedRun]);
        return json({ successful: true, error: null, data: completedRun });
      }
      if (url.includes(`/api/v1/tenants/${EVAL_TENANT_ID}/evaluation-runs/${EVAL_RUN_ID}/export?format=csv`)) {
        return new Response("\uFEFFquestionId,question\r\nevq-1,Test", {
          status: 200,
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="evaluation-${EVAL_RUN_ID}.csv"`,
          },
        });
      }
      if (url.includes(`/api/v1/tenants/${EVAL_TENANT_ID}/evaluation-runs/${EVAL_RUN_ID}/export?format=json`)) {
        return json(
          { successful: false, data: null, error: { errorCode: "ACCESS_DENIED", errorMessage: "Denied", fieldErrors: {} } },
          403,
        );
      }
      if (url.includes(`/api/v1/tenants/${EVAL_TENANT_ID}/evaluation-sets/${EVAL_SET_ID}?revision=`) && method === "DELETE") {
        currentSets = [];
        return new Response(null, { status: 204 });
      }
      return json({ successful: false, data: null, error: { errorCode: "RESOURCE_NOT_FOUND", errorMessage: "Not found", fieldErrors: {} } }, 404);
    });

    const { user } = renderApp(<App />, "/admin/evaluation");
    const tenantSelect = await screen.findByLabelText("Tổ chức");
    await user.selectOptions(tenantSelect, EVAL_TENANT_ID);

    // Wait for set list and detail to load, then start run
    const runBtn = await screen.findByRole("button", { name: /Chạy đánh giá/i });
    await user.click(runBtn);

    // Expect sequential advance calls [0, 1] and completed metrics with truthful null reasons
    await waitFor(() => {
      expect(advanceCalls).toEqual([0, 1]);
    });
    expect((await screen.findAllByText(/85\.5%/)).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/reference_token_f1/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Chưa đo được/i).length).toBeGreaterThan(0);

    // Export CSV succeeds
    await user.click(screen.getByRole("button", { name: /Xuất CSV/i }));
    await waitFor(() => {
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
    });

    // Export JSON 403 surfaces alert without downloading
    await user.click(screen.getByRole("button", { name: /Xuất JSON/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/không có quyền/i);
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);

    // Soft-delete set
    await user.click(screen.getByRole("button", { name: /Xóa Bộ đánh giá Giải tích 1/i }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /Xác nhận xóa/i }));
    expect(await screen.findByText(/Đã xóa mềm bộ đánh giá/i)).toBeInTheDocument();
  });

  it("halts advance loop on 429 EVALUATION_CASE_BUDGET_EXCEEDED and handles Cancel cleanly", async () => {
    vi.stubEnv("VITE_REAL_AUTH_ENABLED", "true");
    vi.stubEnv("VITE_EVALUATION_MANAGEMENT_ENABLED", "true");
    const base = makeAuthTenantsCourses("lecturer");
    const queuedRun = makeRunView();
    const cancelledRun = makeRunView({ status: "cancelled" });
    let advanceCount = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.endsWith("/api/v1/auth/me")) return json(base.me);
      if (url.endsWith("/api/v1/auth/csrf")) return json(base.csrf);
      if (url.includes("/api/v1/tenants?")) return json(base.tenants);
      if (url.includes(`/api/v1/tenants/${EVAL_TENANT_ID}/courses`)) return json(base.courses);
      if (url.includes(`/evaluation-sets?`)) return json({ successful: true, error: null, data: makeSetPage() });
      if (url.endsWith(`/evaluation-sets/${EVAL_SET_ID}`)) return json({ successful: true, error: null, data: makeSetView() });
      if (url.includes(`/evaluation-runs?`)) return json({ successful: true, error: null, data: makeRunPage([]) });
      if (url.endsWith(`/evaluation-sets/${EVAL_SET_ID}/runs`) && method === "POST") {
        return json({ successful: true, error: null, data: queuedRun }, 202);
      }
      if (url.endsWith(`/evaluation-runs/${EVAL_RUN_ID}/advance`) && method === "POST") {
        advanceCount += 1;
        return json(
          {
            successful: false,
            data: null,
            error: { errorCode: "EVALUATION_CASE_BUDGET_EXCEEDED", errorMessage: "Limit reached", fieldErrors: {} },
          },
          429,
          { "Retry-After": "60" },
        );
      }
      if (url.endsWith(`/evaluation-runs/${EVAL_RUN_ID}/cancel`) && method === "POST") {
        return json({ successful: true, error: null, data: cancelledRun }, 200);
      }
      return json({ successful: true, error: null, data: queuedRun });
    });

    const { user } = renderApp(<App />, "/admin/evaluation");
    await user.selectOptions(await screen.findByLabelText("Tổ chức"), EVAL_TENANT_ID);

    await user.click(await screen.findByRole("button", { name: /Chạy đánh giá/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/vượt hạn mức số câu đánh giá/i);
    expect(advanceCount).toBe(1);

    await user.click(screen.getByRole("button", { name: /Hủy lần chạy/i }));
    expect(await screen.findByText(/Đã hủy lần chạy\. Các kết quả đến muộn sẽ bị chặn/i)).toBeInTheDocument();
  });

  it("handles edit modal 409 CONFLICT reload, single-step advance + resume, and run detail errors", async () => {
    vi.stubEnv("VITE_REAL_AUTH_ENABLED", "true");
    vi.stubEnv("VITE_EVALUATION_MANAGEMENT_ENABLED", "true");
    const base = makeAuthTenantsCourses("tenant_admin");

    let currentSet = makeSetView({ revision: 1 });
    let putAttempts = 0;
    const queuedRun = makeRunView();
    const step1Run = makeRunView({
      status: "queued",
      nextIndex: 1,
      progress: 50,
      summary: { ...queuedRun.summary, completed: 1 },
      cases: [makeCompletedRunView().cases[0], queuedRun.cases[1]],
    });
    const completedRun = makeCompletedRunView();
    let getRunErrorOnce = true;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.endsWith("/api/v1/auth/me")) return json(base.me);
      if (url.endsWith("/api/v1/auth/csrf")) return json(base.csrf);
      if (url.includes("/api/v1/tenants?")) return json(base.tenants);
      if (url.includes(`/api/v1/tenants/${EVAL_TENANT_ID}/courses`)) return json(base.courses);
      if (url.includes("/evaluation-sets?")) {
        return json({ successful: true, error: null, data: makeSetPage([makeSetSummary({ revision: currentSet.revision, name: currentSet.name })]) });
      }
      if (url.endsWith(`/evaluation-sets/${EVAL_SET_ID}`) && method === "GET") {
        return json({ successful: true, error: null, data: currentSet });
      }
      if (url.endsWith(`/evaluation-sets/${EVAL_SET_ID}`) && method === "PUT") {
        putAttempts += 1;
        if (putAttempts === 1) {
          currentSet = makeSetView({ revision: 2, name: "Bộ đã sửa ở phiên khác" });
          return json({ successful: false, data: null, error: { errorCode: "CONFLICT", errorMessage: "Revision changed", fieldErrors: {} } }, 409);
        }
        const body = JSON.parse(String(init?.body));
        currentSet = makeSetView({ revision: 3, name: body.name });
        return json({ successful: true, error: null, data: currentSet }, 200);
      }
      if (url.includes("/evaluation-runs?")) {
        return json({ successful: true, error: null, data: makeRunPage([queuedRun]) });
      }
      if (url.endsWith(`/evaluation-runs/${EVAL_RUN_ID}`) && method === "GET") {
        if (getRunErrorOnce) {
          getRunErrorOnce = false;
          return json({ successful: false, data: null, error: { errorCode: "DEPENDENCY_UNAVAILABLE", errorMessage: "Unavailable", fieldErrors: {} } }, 503);
        }
        return json({ successful: true, error: null, data: queuedRun });
      }
      if (url.endsWith(`/evaluation-runs/${EVAL_RUN_ID}/advance`) && method === "POST") {
        const body = JSON.parse(String(init?.body));
        return json({ successful: true, error: null, data: body.expectedIndex === 0 ? step1Run : completedRun });
      }
      return json({ successful: true, error: null, data: queuedRun });
    });

    const { user } = renderApp(<App />, "/admin/evaluation");
    await user.selectOptions(await screen.findByLabelText("Tổ chức"), EVAL_TENANT_ID);

    // Edit modal 409 CONFLICT -> reload -> save succeeds
    await user.click(await screen.findByRole("button", { name: /Chỉnh sửa Bộ đánh giá Giải tích 1/i }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /Lưu thay đổi/i }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/Dữ liệu đã thay đổi/i);
    await user.click(within(dialog).getByRole("button", { name: /Tải lại bộ đánh giá/i }));
    await waitFor(() => {
      expect(within(dialog).getByLabelText(/Tên bộ đánh giá/i)).toHaveValue("Bộ đã sửa ở phiên khác");
    });
    await user.click(within(dialog).getByRole("button", { name: /Lưu thay đổi/i }));
    expect(await screen.findByText(/Đã cập nhật "Bộ đã sửa ở phiên khác" \(rev 3\)/i)).toBeInTheDocument();

    // Open historical run -> first GET 503 surfaces alert -> retry succeeds -> 1-step advance -> resume
    await user.click(screen.getByRole("button", { name: /Xem chi tiết/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/tạm thời chưa khả dụng/i);
    await user.click(screen.getByRole("button", { name: /Thử lại/i }));
    const stepBtn = await screen.findByRole("button", { name: /Chạy 1 câu/i });
    await user.click(stepBtn);
    expect(await screen.findByText(/Đã chạy xong bước #1/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Tiếp tục chạy/i }));
    expect((await screen.findAllByText(/85\.5%/)).length).toBeGreaterThanOrEqual(2);
  });

  it("advances a newly started Run 2 to completion even while Run 1 is already displayed (Finding #1 regression)", async () => {
    vi.stubEnv("VITE_REAL_AUTH_ENABLED", "true");
    vi.stubEnv("VITE_EVALUATION_MANAGEMENT_ENABLED", "true");
    const base = makeAuthTenantsCourses("tenant_admin");

    const run1Id = EVAL_RUN_ID;
    const run2Id = `evr-${"c".repeat(64)}`;
    const run1Completed = makeCompletedRunView({ id: run1Id });
    const run2Queued = makeRunView({ id: run2Id });
    const run2Step1 = makeRunView({
      id: run2Id,
      status: "queued",
      nextIndex: 1,
      progress: 50,
      summary: { ...run2Queued.summary, completed: 1 },
      cases: [run1Completed.cases[0], run2Queued.cases[1]],
    });
    const run2Completed = makeCompletedRunView({ id: run2Id });
    const run2Advanced: number[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.endsWith("/api/v1/auth/me")) return json(base.me);
      if (url.endsWith("/api/v1/auth/csrf")) return json(base.csrf);
      if (url.includes("/api/v1/tenants?")) return json(base.tenants);
      if (url.includes(`/api/v1/tenants/${EVAL_TENANT_ID}/courses`)) return json(base.courses);
      if (url.includes("/evaluation-sets?")) return json({ successful: true, error: null, data: makeSetPage() });
      if (url.endsWith(`/evaluation-sets/${EVAL_SET_ID}`)) return json({ successful: true, error: null, data: makeSetView() });
      if (url.includes("/evaluation-runs?")) return json({ successful: true, error: null, data: makeRunPage([run1Completed]) });
      if (url.endsWith(`/evaluation-runs/${run1Id}`)) return json({ successful: true, error: null, data: run1Completed });
      if (url.endsWith(`/evaluation-sets/${EVAL_SET_ID}/runs`) && method === "POST") {
        return json({ successful: true, error: null, data: run2Queued }, 202);
      }
      if (url.endsWith(`/evaluation-runs/${run2Id}/advance`) && method === "POST") {
        const body = JSON.parse(String(init?.body));
        run2Advanced.push(body.expectedIndex);
        return json({ successful: true, error: null, data: body.expectedIndex === 0 ? run2Step1 : run2Completed });
      }
      return json({ successful: true, error: null, data: run2Completed });
    });

    const { user } = renderApp(<App />, "/admin/evaluation");
    await user.selectOptions(await screen.findByLabelText("Tổ chức"), EVAL_TENANT_ID);

    // Open Run 1 first so activeRun is non-null ("evr-bbb...")
    await user.click(await screen.findByRole("button", { name: /Xem chi tiết/i }));
    await screen.findByText(new RegExp(`Lần chạy ${run1Id.slice(0, 14)}`));

    // Start Run 2 while Run 1 is displayed — must advance both [0, 1] to completion
    await user.click(screen.getByRole("button", { name: /Chạy đánh giá/i }));
    await waitFor(() => {
      expect(run2Advanced).toEqual([0, 1]);
    });
    expect(await screen.findByText(new RegExp(`Lần chạy ${run2Id.slice(0, 14)}`))).toBeInTheDocument();
  });

  it("pauses auto-advance cleanly mid-loop and creates a set with optional expectedSources", async () => {
    vi.stubEnv("VITE_REAL_AUTH_ENABLED", "true");
    vi.stubEnv("VITE_EVALUATION_MANAGEMENT_ENABLED", "true");
    const base = makeAuthTenantsCourses("tenant_admin");

    const queuedRun = makeRunView();
    const step1Run = makeRunView({
      status: "queued",
      nextIndex: 1,
      progress: 50,
      summary: { ...queuedRun.summary, completed: 1 },
      cases: [makeCompletedRunView().cases[0], queuedRun.cases[1]],
    });
    const completedRun = makeCompletedRunView();
    let resolveStep0: ((res: Response) => void) | null = null;
    const advanceIndexes: number[] = [];
    let createdPayload: unknown = null;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.endsWith("/api/v1/auth/me")) return json(base.me);
      if (url.endsWith("/api/v1/auth/csrf")) return json(base.csrf);
      if (url.includes("/api/v1/tenants?")) return json(base.tenants);
      if (url.includes(`/api/v1/tenants/${EVAL_TENANT_ID}/courses`)) return json(base.courses);
      if (url.includes("/evaluation-sets?")) return json({ successful: true, error: null, data: makeSetPage() });
      if (url.endsWith("/evaluation-sets") && method === "POST") {
        createdPayload = JSON.parse(String(init?.body));
        const body = createdPayload as { name: string; courseId: string; questions: unknown[] };
        return json({ successful: true, error: null, data: makeSetView({ name: body.name, questionCount: body.questions.length }) }, 201);
      }
      if (url.endsWith(`/evaluation-sets/${EVAL_SET_ID}`)) return json({ successful: true, error: null, data: makeSetView() });
      if (url.includes("/evaluation-runs?")) return json({ successful: true, error: null, data: makeRunPage([]) });
      if (url.endsWith(`/evaluation-sets/${EVAL_SET_ID}/runs`) && method === "POST") {
        return json({ successful: true, error: null, data: queuedRun }, 202);
      }
      if (url.endsWith(`/evaluation-runs/${EVAL_RUN_ID}/advance`) && method === "POST") {
        const body = JSON.parse(String(init?.body));
        advanceIndexes.push(body.expectedIndex);
        if (body.expectedIndex === 0) {
          return new Promise<Response>((resolve) => {
            resolveStep0 = resolve;
          });
        }
        return json({ successful: true, error: null, data: completedRun });
      }
      return json({ successful: true, error: null, data: completedRun });
    });

    const { user } = renderApp(<App />, "/admin/evaluation");
    await user.selectOptions(await screen.findByLabelText("Tổ chức"), EVAL_TENANT_ID);

    // 1. Create Set via modal including optional expectedSources
    await user.click(await screen.findByRole("button", { name: /Tạo bộ đánh giá/i }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/Tên bộ đánh giá/i), "Bộ mới có nguồn");
    await user.type(within(dialog).getByLabelText(/Nội dung câu hỏi/i), "Định nghĩa giới hạn?");
    await user.type(within(dialog).getByLabelText(/Đáp án tham chiếu/i), "Giới hạn dãy số hội tụ.");
    await user.click(within(dialog).getByRole("button", { name: /Thêm nguồn kỳ vọng/i }));
    await user.type(within(dialog).getByLabelText(/Câu hỏi #1 mã tài liệu #1/i), "doc-99");
    await user.type(within(dialog).getByLabelText(/Câu hỏi #1 mã chunk #1/i), "chunk-7");
    await user.click(within(dialog).getByRole("button", { name: /^Tạo bộ đánh giá$/i }));

    await waitFor(() => {
      expect(createdPayload).toMatchObject({
        name: "Bộ mới có nguồn",
        questions: [
          {
            question: "Định nghĩa giới hạn?",
            referenceAnswer: "Giới hạn dãy số hội tụ.",
            expectedSources: [{ documentId: "doc-99", chunkId: "chunk-7" }],
          },
        ],
      });
    });

    // 2. Start run, click Pause while step 0 is in-flight, verify loop stops before step 1, then Resume
    await user.click(screen.getByRole("button", { name: /Chạy đánh giá/i }));
    const pauseBtn = await screen.findByRole("button", { name: /Tạm dừng/i });
    await user.click(pauseBtn);
    expect(resolveStep0).not.toBeNull();
    resolveStep0!(json({ successful: true, error: null, data: step1Run }));

    expect(await screen.findByText(/Đã tạm dừng vòng lặp trên trình duyệt/i)).toBeInTheDocument();
    expect(advanceIndexes).toEqual([0]);

    await user.click(screen.getByRole("button", { name: /Tiếp tục chạy/i }));
    await waitFor(() => {
      expect(advanceIndexes).toEqual([0, 1]);
    });
  });

  it("restores organization from URL tenantId and does not auto-select when total tenants exceed 1", async () => {
    vi.stubEnv("VITE_REAL_AUTH_ENABLED", "true");
    vi.stubEnv("VITE_EVALUATION_MANAGEMENT_ENABLED", "true");
    const base = makeAuthTenantsCourses("student");
    const multiTotalTenants = shared({
      ...tenantPage([{ ...tenant, id: EVAL_TENANT_ID, role: "student" }]),
      pagination: { page: 1, limit: 1, total: 2, totalPages: 2 },
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/api/v1/auth/me")) return json(base.me);
      if (url.endsWith("/api/v1/auth/csrf")) return json(base.csrf);
      if (url.includes("/api/v1/tenants?")) return json(multiTotalTenants);
      return json({ successful: false, data: null, error: { errorCode: "ACCESS_DENIED", errorMessage: "Denied", fieldErrors: {} } }, 403);
    });

    const view = renderApp(<App />, "/admin/evaluation");
    const select = await screen.findByLabelText("Tổ chức");
    expect(select).toHaveValue("");
    view.unmount();

    renderApp(<App />, `/admin/evaluation?tenantId=${EVAL_TENANT_ID}`);
    expect(await screen.findByText(/Tài khoản sinh viên không có quyền quản lý hoặc chạy Đánh giá AI/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Tổ chức")).toHaveValue(EVAL_TENANT_ID);
  });
});
