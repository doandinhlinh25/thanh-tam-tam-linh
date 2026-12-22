import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../../app/App";
import { renderApp } from "../../../test/renderApp";
import { account } from "../../../test/authFixtures";
import { courseId, coursePage, failure, secondTenantId, shared, tenant, tenantId, tenantPage } from "../../../test/workspaceFixtures";
import { aiUsageGroupCourseModel, aiUsageReport } from "../../../test/aiUsageFixtures";

const path = "/workspace/ai-usage";
const ok = (body: unknown, status = 200) => Response.json(shared(body), { status });
const fail = (status: number, code: string, headers?: Record<string, string>) =>
  Response.json(failure(code), { status, headers });
const secondTenant = { ...tenant, id: secondTenantId, code: "TT2", name: "Tổ chức 2" };

const selectTenant = async (id = tenantId) =>
  fireEvent.change(await screen.findByLabelText("Tổ chức", { selector: "select" }), { target: { value: id } });

const tenantsMock = vi.fn<() => Promise<Response>>();
const coursesMock = vi.fn<() => Promise<Response>>();
const usageMock = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>();
let authReads = 0;

beforeEach(() => {
  vi.stubEnv("VITE_REAL_AUTH_ENABLED", "true");
  vi.stubEnv("VITE_AI_USAGE_REPORTS_ENABLED", "true");
  vi.stubEnv("VITE_DOCUMENT_READS_ENABLED", "false");
  authReads = 0;

  tenantsMock.mockReset().mockImplementation(async () => ok(tenantPage([tenant, secondTenant])));
  coursesMock.mockReset().mockImplementation(async () => ok(coursePage()));
  usageMock.mockReset().mockImplementation(async (url, init) => {
    const requestedTenant = new Headers(init.headers).get("X-Tenant-Id") ?? tenantId;
    const groupBy = (url.searchParams.get("groupBy") ?? "day") as "day" | "course" | "model" | "day-course-model";
    return ok(aiUsageReport({ tenantId: requestedTenant, groupBy }));
  });

  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: URL | RequestInfo, init: RequestInit = {}) => {
      const url = input instanceof URL ? input : new URL(typeof input === "string" ? input : input.url, "http://localhost");
      const route = url.pathname;
      if (route.endsWith("/auth/me")) {
        authReads += 1;
        return Response.json({ code: "success", account });
      }
      if (route.endsWith("/auth/csrf")) {
        return Response.json({ code: "success", csrfToken: "fixture-csrf" });
      }
      if (route === "/api/v1/tenants") return tenantsMock();
      if (route.endsWith("/courses")) return coursesMock();
      if (route.endsWith("/ai-usage")) return usageMock(url, init);
      throw new Error(`Unexpected request: ${route}`);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("AiUsagePage (PR-FE-6)", () => {
  it.each(["VITE_AI_USAGE_REPORTS_ENABLED", "VITE_REAL_AUTH_ENABLED"])(
    "AC-01: keeps /workspace/ai-usage closed and sends zero API calls when %s is false",
    async flag => {
      vi.stubEnv(flag, "false");
      renderApp(<App />, path);
      await screen.findByText("Báo cáo tiêu thụ AI chưa được bật.");
      expect(tenantsMock).not.toHaveBeenCalled();
      expect(usageMock).not.toHaveBeenCalled();
    },
  );

  it("AC-02: shows tab for owner/admin/lecturer and hides tab for student while honoring 403 ACCESS_DENIED", async () => {
    tenantsMock.mockResolvedValueOnce(ok(tenantPage([{ ...tenant, role: "student" }])));
    usageMock.mockResolvedValueOnce(fail(403, "ACCESS_DENIED"));
    renderApp(<App />, path);
    await selectTenant();
    await screen.findByText("Bạn không có quyền xem báo cáo tiêu thụ AI của tổ chức này.");
    expect(screen.queryByRole("link", { name: "Báo cáo AI" })).not.toBeInTheDocument();
  });

  it("AC-03 & AC-05: enters from AccountPage, loads default report with X-Tenant-Id, and renders separate dual-ledger quotas", async () => {
    const { user } = renderApp(<App />, "/account");
    await user.click(await screen.findByRole("link", { name: "Báo cáo AI" }));
    await selectTenant();

    await screen.findByText("Chat runtime quota");
    expect(screen.getByText("Tenant reservation quota")).toBeInTheDocument();
    expect(screen.getByText("Không giới hạn (đã tắt)")).toBeInTheDocument();
    expect(screen.getByText("Không áp dụng")).toBeInTheDocument();
    expect(screen.getByText("chat.model_usage")).toBeInTheDocument();
    expect(screen.getByText("tenant.chat_quota_daily")).toBeInTheDocument();
    expect(screen.getByText("Ngày áp dụng (giờ Việt Nam)")).toBeInTheDocument();
    expect(screen.getByText("Đặt lại lúc")).toBeInTheDocument();
    expect(screen.getAllByText("4.180")).toHaveLength(2);

    expect(usageMock).toHaveBeenCalledTimes(1);
    const [url, init] = usageMock.mock.calls[0];
    expect(url.search).toBe("?groupBy=day&page=1&pageSize=20");
    expect(new Headers(init.headers).get("X-Tenant-Id")).toBe(tenantId);
  });

  it("AC-06: hides tenant quota cards and displays lecturer scope note when quota is null", async () => {
    tenantsMock.mockResolvedValueOnce(ok(tenantPage([{ ...tenant, role: "lecturer" }])));
    usageMock.mockResolvedValueOnce(ok(aiUsageReport({ quota: null })));
    renderApp(<App />, path);
    await selectTenant();

    await screen.findByText(/Báo cáo chỉ bao gồm các môn học bạn được phân công/);
    expect(screen.queryByText("Chat runtime quota")).not.toBeInTheDocument();
    expect(screen.queryByText("Tenant reservation quota")).not.toBeInTheDocument();
  });

  it("AC-04 & AC-07: validates filters client-side, applies groupBy/model/course/pagination, and shows quality warning + unknown model label", async () => {
    usageMock
      .mockResolvedValueOnce(ok(aiUsageReport()))
      .mockResolvedValueOnce(
        ok(
          aiUsageReport({
            groupBy: "day-course-model",
            totals: {
              requestCount: 6,
              llmCallCount: 4,
              promptTokens: 800,
              completionTokens: 250,
              totalTokens: 1050,
              invalidTokenRecordCount: 1,
              modelUnavailableRequests: 2,
            },
            items: [aiUsageGroupCourseModel],
            page: 1,
            pageSize: 50,
            totalGroups: 60,
            totalPages: 2,
          }),
        ),
      )
      .mockResolvedValueOnce(
        ok(
          aiUsageReport({
            groupBy: "day-course-model",
            items: [aiUsageGroupCourseModel],
            page: 2,
            pageSize: 50,
            totalGroups: 60,
            totalPages: 2,
          }),
        ),
      );

    const { user } = renderApp(<App />, path);
    await selectTenant();
    await screen.findByText("Chat runtime quota");

    // Invalid model (leading whitespace) blocked before API call
    await user.type(screen.getByLabelText(/Model/), " gpt-4o");
    await user.click(screen.getByRole("button", { name: "Áp dụng bộ lọc" }));
    await screen.findByText("Tên model không được có khoảng trắng ở đầu hoặc cuối.");
    expect(usageMock).toHaveBeenCalledTimes(1);

    // Valid filters
    await user.clear(screen.getByLabelText(/Model/));
    fireEvent.change(screen.getByLabelText("Môn học"), { target: { value: courseId } });
    fireEvent.change(screen.getByLabelText("Nhóm theo"), { target: { value: "day-course-model" } });
    fireEvent.change(screen.getByLabelText("Số dòng mỗi trang"), { target: { value: "50" } });
    await user.click(screen.getByRole("button", { name: "Áp dụng bộ lọc" }));

    await screen.findByText("Không rõ model");
    expect(screen.getByText(/Có 1 bản ghi thiếu hoặc có giá trị token không hợp lệ/)).toBeInTheDocument();
    expect(screen.getByText(/Có 2 lượt phản hồi không ghi nhận được tên model/)).toBeInTheDocument();

    // Pagination page 2
    await user.click(screen.getByRole("button", { name: "Trang sau" }));
    await waitFor(() => expect(usageMock).toHaveBeenCalledTimes(3));
    expect(usageMock.mock.calls[2][0].searchParams.get("page")).toBe("2");
    expect(usageMock.mock.calls[2][0].searchParams.get("courseId")).toBe(courseId);
  });

  it("AC-08: clears stale rows on 409 SCOPE_CHANGED, supports 404 course reset, preserves session on 503, and revalidates on 401 SESSION_INVALID", async () => {
    usageMock
      .mockResolvedValueOnce(ok(aiUsageReport()))
      .mockResolvedValueOnce(fail(409, "SCOPE_CHANGED"))
      .mockResolvedValueOnce(ok(aiUsageReport()))
      .mockResolvedValueOnce(fail(404, "RESOURCE_NOT_FOUND"))
      .mockResolvedValueOnce(ok(aiUsageReport()))
      .mockResolvedValueOnce(fail(503, "USAGE_STORAGE_UNAVAILABLE"))
      .mockResolvedValueOnce(fail(401, "SESSION_INVALID"));

    const { user } = renderApp(<App />, path);
    await selectTenant();
    await screen.findByText("Chat runtime quota");

    // 409 SCOPE_CHANGED clears stale data
    await user.click(screen.getByRole("button", { name: "Làm mới báo cáo" }));
    await screen.findByText(/Phạm vi quyền báo cáo hoặc ngày UTC vừa thay đổi/);
    expect(screen.queryByText("Chat runtime quota")).not.toBeInTheDocument();

    // Retry recovers
    await user.click(screen.getByRole("button", { name: "Tải lại báo cáo" }));
    await screen.findByText("Chat runtime quota");

    // 404 with active course filter offers "Bỏ lọc môn học"
    fireEvent.change(screen.getByLabelText("Môn học"), { target: { value: courseId } });
    await user.click(screen.getByRole("button", { name: "Áp dụng bộ lọc" }));
    await screen.findByText(/Môn học đang lọc không còn khả dụng/);
    await user.click(screen.getByRole("button", { name: "Bỏ lọc môn học" }));
    await screen.findByText("Chat runtime quota");

    // 503 preserves session
    const readsBefore503 = authReads;
    await user.click(screen.getByRole("button", { name: "Làm mới báo cáo" }));
    await screen.findByText(/Phiên đăng nhập của bạn vẫn được giữ nguyên/);
    expect(authReads).toBe(readsBefore503);

    // 401 SESSION_INVALID triggers session revalidation
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    await waitFor(() => expect(authReads).toBeGreaterThan(readsBefore503));
  });

  it("AC-08: displays 403 FEATURE_DISABLED and preserves unvalidated draft edits when clearing 404 course filter", async () => {
    usageMock
      .mockResolvedValueOnce(ok(aiUsageReport()))
      .mockResolvedValueOnce(fail(404, "RESOURCE_NOT_FOUND"))
      .mockResolvedValueOnce(ok(aiUsageReport()))
      .mockResolvedValueOnce(fail(403, "FEATURE_DISABLED"));

    const { user } = renderApp(<App />, path);
    await selectTenant();
    await screen.findByText("Chat runtime quota");

    fireEvent.change(screen.getByLabelText("Môn học"), { target: { value: courseId } });
    await user.click(screen.getByRole("button", { name: "Áp dụng bộ lọc" }));
    await screen.findByText(/Môn học đang lọc không còn khả dụng/);

    // Edit draft.model to invalid value without submitting, then click "Bỏ lọc môn học"
    await user.type(screen.getByLabelText(/Model/), " bad-model");
    await user.click(screen.getByRole("button", { name: "Bỏ lọc môn học" }));
    await screen.findByText("Chat runtime quota");
    expect(usageMock.mock.calls[2][0].searchParams.get("model")).toBeNull();
    expect(usageMock.mock.calls[2][0].searchParams.get("courseId")).toBeNull();

    // 403 FEATURE_DISABLED
    await user.click(screen.getByRole("button", { name: "Làm mới báo cáo" }));
    await screen.findByText("Báo cáo tiêu thụ AI hiện chưa được bật trên máy chủ.");
  });

  it("AC-04, AC-05 & AC-08: covers active chatRuntime quota, null tenantReservations, out-of-range page recovery, and 429 Retry-After", async () => {
    usageMock
      .mockResolvedValueOnce(
        ok(
          aiUsageReport({
            quota: {
              scope: "tenant",
              day: "2026-12-20",
              resetAt: "2026-12-21T00:00:00Z",
              chatRuntime: { enabled: true, limit: 100, used: 25, remaining: 75, source: "chat.model_usage" },
              tenantReservations: null,
              perCourseOrModelLimits: false,
              historicalLimitSnapshots: false,
            },
            page: 1,
            pageSize: 20,
            totalGroups: 25,
            totalPages: 2,
          }),
        ),
      )
      .mockResolvedValueOnce(
        ok(
          aiUsageReport({
            items: [],
            page: 2,
            pageSize: 20,
            totalGroups: 10,
            totalPages: 1,
          }),
        ),
      )
      .mockResolvedValueOnce(ok(aiUsageReport({ page: 1, pageSize: 20, totalGroups: 10, totalPages: 1 })))
      .mockResolvedValueOnce(fail(429, "RATE_LIMITED", { "Retry-After": "30" }));

    const { user } = renderApp(<App />, path);
    await selectTenant();

    // Active chatRuntime + null tenantReservations
    await screen.findByText("Đang bật");
    expect(screen.getByText("100")).toBeInTheDocument();
    expect(screen.getByText("75")).toBeInTheDocument();
    expect(screen.getByText("Chưa có dữ liệu hạn mức đặt chỗ cho tổ chức này.")).toBeInTheDocument();

    // Navigate to page 2 which is now out of range (items: [], totalGroups: 10, totalPages: 1)
    await user.click(screen.getByRole("button", { name: "Trang sau" }));
    await screen.findByText(/Trang 2 vượt quá số trang hiện có/);
    await user.click(screen.getByRole("button", { name: "Quay lại trang 1" }));
    await waitFor(() => expect(usageMock).toHaveBeenCalledTimes(3));
    expect(usageMock.mock.calls[2][0].searchParams.get("page")).toBe("1");

    // 429 Retry-After disables retry button with countdown
    await user.click(screen.getByRole("button", { name: "Làm mới báo cáo" }));
    await screen.findByText("Quá nhiều yêu cầu. Vui lòng chờ trước khi thử lại.");
    expect(screen.getByRole("button", { name: /Thử lại/ })).toBeDisabled();
  });

  it("AC-09: switching tenant resets filters and isolates report data", async () => {
    const { user } = renderApp(<App />, path);
    await selectTenant(tenantId);
    await screen.findByText("Chat runtime quota");

    await user.type(screen.getByLabelText(/Model/), "gpt-4o-mini");
    expect(screen.getByLabelText(/Model/)).toHaveValue("gpt-4o-mini");

    await selectTenant(secondTenantId);
    await waitFor(() => expect(screen.getByLabelText(/Model/)).toHaveValue(""));
    const lastCall = usageMock.mock.calls.at(-1);
    expect(new Headers(lastCall?.[1].headers).get("X-Tenant-Id")).toBe(secondTenantId);
  });
});
