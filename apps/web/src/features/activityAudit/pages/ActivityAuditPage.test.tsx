import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../../app/App";
import { renderApp } from "../../../test/renderApp";
import { account } from "../../../test/authFixtures";
import { coursePage, secondTenantId, shared, tenant, tenantId, tenantPage } from "../../../test/workspaceFixtures";
import {
  activityEventLegacyV1,
  activityEventV2,
  activityList,
  actorId,
  eventIdV1,
  eventIdV2,
  reportingError,
  reportingSuccess,
} from "../../../test/activityAuditFixtures";

const path = "/workspace/activity";
const okShared = (body: unknown) => Response.json(shared(body), { status: 200 });
const okReporting = (body: unknown) => Response.json(reportingSuccess(body), { status: 200 });
const failReporting = (status: number, reasonCode: string, headers?: Record<string, string>) =>
  Response.json(reportingError(reasonCode), { status, headers });
const secondTenant = { ...tenant, id: secondTenantId, code: "TT2", name: "Tổ chức 2" };

const selectTenant = async (id = tenantId) =>
  fireEvent.change(await screen.findByLabelText("Tổ chức", { selector: "select" }), { target: { value: id } });

const tenantsMock = vi.fn<() => Promise<Response>>();
const coursesMock = vi.fn<() => Promise<Response>>();
const listMock = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>();
const detailMock = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>();
const exportMock = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>();
let authReads = 0;

beforeEach(() => {
  vi.stubEnv("VITE_REAL_AUTH_ENABLED", "true");
  vi.stubEnv("VITE_ACTIVITY_AUDIT_ENABLED", "true");
  vi.stubEnv("VITE_DOCUMENT_READS_ENABLED", "false");
  authReads = 0;

  tenantsMock.mockReset().mockImplementation(async () => okShared(tenantPage([{ ...tenant, role: "tenant_owner" }, { ...secondTenant, role: "tenant_admin" }])));
  coursesMock.mockReset().mockImplementation(async () => okShared(coursePage()));
  listMock.mockReset().mockImplementation(async (url, init) => {
    const requestedTenant = new Headers(init.headers).get("X-Tenant-Id") ?? tenantId;
    const page = Number(url.searchParams.get("page") ?? "1");
    const pageSize = Number(url.searchParams.get("pageSize") ?? "20");
    return okReporting(
      activityList({
        items: [
          { ...activityEventV2, tenantId: requestedTenant },
          { ...activityEventLegacyV1, tenantId: requestedTenant },
        ],
        page,
        pageSize,
      }),
    );
  });
  detailMock.mockReset().mockImplementation(async (url, init) => {
    const requestedTenant = new Headers(init.headers).get("X-Tenant-Id") ?? tenantId;
    const isV1 = url.pathname.endsWith(eventIdV1);
    return okReporting(isV1 ? { ...activityEventLegacyV1, tenantId: requestedTenant } : { ...activityEventV2, tenantId: requestedTenant });
  });
  exportMock.mockReset().mockImplementation(async (url, init) => {
    const requestedTenant = new Headers(init.headers).get("X-Tenant-Id") ?? tenantId;
    const format = url.searchParams.get("format") ?? "json";
    return new Response(format === "csv" ? "\uFEFFid,action\n1,course:update\n" : JSON.stringify({ tenantId: requestedTenant, items: [], count: 0 }), {
      status: 200,
      headers: {
        "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="activity-${requestedTenant}.${format}"`,
      },
    });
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
      if (route.endsWith("/auth/csrf")) return Response.json({ code: "success", csrfToken: "fixture-csrf" });
      if (route === "/api/v1/tenants") return tenantsMock();
      if (route.endsWith("/courses")) return coursesMock();
      if (route.endsWith("/activity")) return listMock(url, init);
      if (route.endsWith("/activity/export")) return exportMock(url, init);
      if (/\/activity\/[a-f0-9]{24}$/.test(route)) return detailMock(url, init);
      throw new Error(`Unexpected request: ${route}`);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("ActivityAuditPage (PR-FE-7)", () => {
  it.each(["VITE_ACTIVITY_AUDIT_ENABLED", "VITE_REAL_AUTH_ENABLED"])(
    "AC-01: keeps /workspace/activity closed and sends zero API calls when %s is false",
    async flag => {
      vi.stubEnv(flag, "false");
      renderApp(<App />, path);
      await screen.findByText("Nhật ký hoạt động chưa được bật.");
      expect(tenantsMock).not.toHaveBeenCalled();
      expect(listMock).not.toHaveBeenCalled();
    },
  );

  it.each(["student", "lecturer"] as const)(
    "AC-02: hides tab for %s and surfaces server 403 ACCESS_DENIED on direct navigation",
    async role => {
      tenantsMock.mockResolvedValueOnce(okShared(tenantPage([{ ...tenant, role }])));
      listMock.mockResolvedValueOnce(failReporting(403, "ACCESS_DENIED"));
      renderApp(<App />, path);
      await selectTenant();
      await screen.findByText(/Chỉ Chủ sở hữu và Quản trị viên tổ chức/);
      expect(screen.queryByRole("link", { name: "Nhật ký hoạt động" })).not.toBeInTheDocument();
    },
  );

  it("AC-03 & AC-04: enters from AccountPage, shows coverage, validates filters, reuses pinned window on page 2, and recovers from out-of-range page", async () => {
    const pinnedWindow = { from: "2026-11-20T00:00:00.000Z", to: "2026-12-20T00:00:00.000Z" };
    listMock
      .mockResolvedValueOnce(okReporting(activityList({ total: 25, page: 1, pageSize: 20, totalPages: 2, window: pinnedWindow })))
      .mockResolvedValueOnce(okReporting(activityList({ items: [], total: 10, page: 2, pageSize: 20, totalPages: 1, window: pinnedWindow })))
      .mockResolvedValueOnce(okReporting(activityList({ total: 10, page: 1, pageSize: 20, totalPages: 1, window: pinnedWindow })));

    const { user } = renderApp(<App />, "/account");
    await user.click(await screen.findByRole("link", { name: "Nhật ký hoạt động" }));
    await selectTenant();

    await screen.findByText("course:update");
    expect(screen.getByText(/Phạm vi nhật ký:/)).toBeInTheDocument();
    expect(listMock.mock.calls[0][0].search).toBe("?page=1&pageSize=20");
    expect(new Headers(listMock.mock.calls[0][1].headers).get("X-Tenant-Id")).toBe(tenantId);

    // Invalid 24-hex Actor ID blocked client-side
    await user.type(screen.getByLabelText(/Actor ID/), "bad-id");
    await user.click(screen.getByRole("button", { name: "Áp dụng bộ lọc" }));
    await screen.findByText(/Actor ID phải gồm đúng 24 ký tự hex/);
    expect(listMock).toHaveBeenCalledTimes(1);
    await user.clear(screen.getByLabelText(/Actor ID/));

    // Page 2 reuses pinned window and shows out-of-range recovery
    await user.click(screen.getByRole("button", { name: "Trang sau" }));
    await screen.findByText(/Trang 2 vượt quá số trang hiện có/);
    expect(listMock.mock.calls[1][0].searchParams.get("from")).toBe(pinnedWindow.from);
    expect(listMock.mock.calls[1][0].searchParams.get("to")).toBe(pinnedWindow.to);

    await user.click(screen.getByRole("button", { name: "Quay lại trang 1" }));
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(3));
    expect(listMock.mock.calls[2][0].searchParams.get("page")).toBe("1");
    expect(listMock.mock.calls[2][0].searchParams.get("from")).toBe(pinnedWindow.from);
    expect(listMock.mock.calls[2][0].searchParams.get("to")).toBe(pinnedWindow.to);
  });

  it("AC-05: opens detail dialog (zero query params), displays legacy v1 fields, restores focus on Escape, and handles 404", async () => {
    detailMock
      .mockResolvedValueOnce(okReporting(activityEventLegacyV1))
      .mockResolvedValueOnce(failReporting(404, "RESOURCE_NOT_FOUND"));

    const { user } = renderApp(<App />, path);
    await selectTenant();
    await screen.findByText("tenant_write");

    const detailButtons = screen.getAllByRole("button", { name: "Chi tiết" });
    await user.click(detailButtons[1]);

    await screen.findByRole("dialog");
    await screen.findByText(eventIdV1);
    expect(screen.getAllByText("Không ghi nhận (bản ghi cũ v1)").length).toBeGreaterThan(0);
    expect(detailMock.mock.calls[0][0].search).toBe("");

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(detailButtons[1]).toHaveFocus();

    // Open event with 404
    await user.click(detailButtons[0]);
    await screen.findByText("Không tìm thấy sự kiện này trong tổ chức hiện tại.");
    expect(detailMock.mock.calls[1][0].pathname.endsWith(eventIdV2)).toBe(true);
  });

  it("AC-06: exports CSV/JSON reusing pinned window (no page/pageSize), revokes object URL, and shows 413 EXPORT_TOO_LARGE inline", async () => {
    const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:fixture-url");
    const revokeUrl = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    exportMock
      .mockResolvedValueOnce(
        new Response("\uFEFFid,action\n1,course:update\n", {
          status: 200,
          headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="activity-${tenantId}.csv"` },
        }),
      )
      .mockResolvedValueOnce(failReporting(413, "EXPORT_TOO_LARGE"));

    const { user } = renderApp(<App />, path);
    await selectTenant();
    await screen.findByText("course:update");

    await user.click(screen.getByRole("button", { name: "Xuất CSV" }));
    await waitFor(() => expect(exportMock).toHaveBeenCalledTimes(1));
    const exportUrl = exportMock.mock.calls[0][0];
    expect(exportUrl.searchParams.get("format")).toBe("csv");
    expect(exportUrl.searchParams.get("page")).toBeNull();
    expect(exportUrl.searchParams.get("pageSize")).toBeNull();
    expect(exportUrl.searchParams.get("from")).toBe("2026-11-20T00:00:00.000Z");
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(revokeUrl).toHaveBeenCalledWith("blob:fixture-url"));

    await user.click(screen.getByRole("button", { name: "Xuất JSON" }));
    await screen.findByText(/Tệp xuất vượt quá giới hạn/);
    // Table remains visible on export error
    expect(screen.getByText("course:update")).toBeInTheDocument();
  });

  it("AC-04 & AC-06: updates pinned window after clicking Làm mới on page 1 so next export uses refreshed window", async () => {
    const window1 = { from: "2026-11-20T00:00:00.000Z", to: "2026-12-20T00:00:00.000Z" };
    const window2 = { from: "2026-11-20T01:00:00.000Z", to: "2026-12-20T01:00:00.000Z" };
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:fixture-refresh");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    listMock
      .mockResolvedValueOnce(okReporting(activityList({ window: window1 })))
      .mockResolvedValueOnce(okReporting(activityList({ window: window2 })));

    const { user } = renderApp(<App />, path);
    await selectTenant();
    await screen.findByText("course:update");

    await user.click(screen.getByRole("button", { name: "Làm mới" }));
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(2));

    await user.click(screen.getByRole("button", { name: "Xuất CSV" }));
    await waitFor(() => expect(exportMock).toHaveBeenCalledTimes(1));
    expect(exportMock.mock.calls[0][0].searchParams.get("from")).toBe(window2.from);
    expect(exportMock.mock.calls[0][0].searchParams.get("to")).toBe(window2.to);
  });

  it("AC-07: handles 403 FEATURE_DISABLED, 429 Retry-After, 503 (preserves session), and 401 SESSION_INVALID (revalidates)", async () => {
    listMock
      .mockResolvedValueOnce(okReporting(activityList()))
      .mockResolvedValueOnce(failReporting(403, "FEATURE_DISABLED"))
      .mockResolvedValueOnce(failReporting(429, "RATE_LIMITED", { "Retry-After": "30" }))
      .mockResolvedValueOnce(failReporting(503, "DEPENDENCY_UNAVAILABLE"))
      .mockResolvedValueOnce(failReporting(401, "SESSION_INVALID"));

    const { user } = renderApp(<App />, path);
    await selectTenant(tenantId);
    await screen.findByText("course:update");

    // 403 FEATURE_DISABLED
    await user.click(screen.getByRole("button", { name: "Làm mới" }));
    await screen.findByText("Nhật ký hoạt động hiện chưa được bật trên máy chủ.");

    // 429 Retry-After
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    await screen.findByText("Quá nhiều yêu cầu. Vui lòng chờ trước khi thử lại.");
    expect(screen.getByRole("button", { name: /Thử lại/ })).toBeDisabled();

    // 503 via Làm mới preserves session
    const readsBefore503 = authReads;
    await user.click(screen.getByRole("button", { name: "Làm mới" }));
    await screen.findByText(/Phiên đăng nhập của bạn vẫn được giữ nguyên/);
    expect(authReads).toBe(readsBefore503);

    // 401 SESSION_INVALID triggers revalidation
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    await waitFor(() => expect(authReads).toBeGreaterThan(readsBefore503));
  });

  it("AC-08: resets filters, closes open detail dialog, and isolates data on tenant switch", async () => {
    const { user } = renderApp(<App />, path);
    await selectTenant(tenantId);
    await screen.findByText("course:update");

    await user.type(screen.getByLabelText(/Actor ID/), actorId);
    expect(screen.getByLabelText(/Actor ID/)).toHaveValue(actorId);
    await user.click(screen.getAllByRole("button", { name: "Chi tiết" })[0]);
    await screen.findByRole("dialog");

    await selectTenant(secondTenantId);
    await waitFor(() => expect(screen.getByLabelText(/Actor ID/)).toHaveValue(""));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const lastCall = listMock.mock.calls.at(-1);
    expect(new Headers(lastCall?.[1].headers).get("X-Tenant-Id")).toBe(secondTenantId);
  });
});
