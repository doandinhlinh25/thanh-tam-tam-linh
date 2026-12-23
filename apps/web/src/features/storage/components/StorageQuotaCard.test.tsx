import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../../app/App";
import { renderApp } from "../../../test/renderApp";
import { account } from "../../../test/authFixtures";
import {
  courseId,
  coursePage,
  dashboard,
  document as docFixture,
  failure,
  pageOf,
  secondTenantId,
  shared,
  storageUsage,
  storageUsageEmpty,
  storageUsageOverQuota,
  storageUsageWarning,
  tenant,
  tenantId,
  tenantPage,
} from "../../../test/workspaceFixtures";
import type { StorageUsage, TenantSummary } from "../../workspace/api/workspaceApi.types";

const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("StorageQuotaCard integration", () => {
  let role: TenantSummary["role"];
  let coursesStatus: number;
  let storageStatus: number;
  let storageErrorCode: string;
  let storagePayload: StorageUsage;
  let storageRequests: URL[];
  let authReads: number;

  beforeEach(() => {
    vi.stubEnv("VITE_REAL_AUTH_ENABLED", "true");
    vi.stubEnv("VITE_DOCUMENT_READS_ENABLED", "true");
    vi.stubEnv("VITE_STORAGE_QUOTA_ENABLED", "true");
    role = "tenant_owner";
    coursesStatus = 200;
    storageStatus = 200;
    storageErrorCode = "STORAGE_POLICY_UNAVAILABLE";
    storagePayload = storageUsage;
    storageRequests = [];
    authReads = 0;

    vi.stubGlobal("fetch", vi.fn(async (input: URL) => {
      const url = new URL(input);
      const path = url.pathname;
      if (path.endsWith("/me")) { authReads++; return response({ code: "success", account }); }
      if (path.endsWith("/csrf")) return response({ code: "success", csrfToken: "test-csrf" });
      if (path === "/api/v1/tenants") {
        return response(shared(tenantPage([
          { ...tenant, role },
          { ...tenant, id: secondTenantId, code: "TT2", name: "Tổ chức thứ hai", role },
        ])));
      }
      if (path.endsWith("/courses")) {
        if (coursesStatus !== 200) return response(failure("DEPENDENCY_UNAVAILABLE"), coursesStatus);
        return response(shared(path.includes(secondTenantId) ? coursePage([]) : coursePage()));
      }
      if (path.endsWith("/dashboard")) return response({ code: "success", data: { ...dashboard, tenantId: path.includes(secondTenantId) ? secondTenantId : tenantId } });
      if (path.endsWith("/documents")) return response(shared(pageOf([docFixture], 1, 1)));
      if (path.endsWith("/storage")) {
        storageRequests.push(url);
        if (storageStatus !== 200) return response(failure(storageErrorCode), storageStatus);
        const currentTenant = path.includes(secondTenantId) ? secondTenantId : tenantId;
        return response(shared({ ...storagePayload, tenantId: currentTenant }));
      }
      throw new Error(`Unexpected test path: ${path}`);
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const selectTenant = async (id = tenantId) => {
    fireEvent.change(await screen.findByLabelText("Tổ chức", { selector: "select" }), { target: { value: id } });
  };

  it("AC-01: hides card and sends 0 /storage requests when VITE_STORAGE_QUOTA_ENABLED is false", async () => {
    vi.stubEnv("VITE_STORAGE_QUOTA_ENABLED", "false");
    renderApp(<App />, "/workspace/dashboard");
    await selectTenant();
    await screen.findByRole("heading", { name: "Tổng quan" });
    expect(screen.queryByRole("region", { name: "Dung lượng lưu trữ tổ chức" })).not.toBeInTheDocument();
    expect(storageRequests).toHaveLength(0);
  });

  it.each(["tenant_owner", "tenant_admin"] as const)("AC-02: renders full card on Overview and compact card on Documents for %s without h2-before-h1 inversion", async (allowedRole) => {
    role = allowedRole;
    const { user } = renderApp(<App />, "/workspace/dashboard");
    await selectTenant();
    await screen.findByText("12 MB / 500 MB");
    const fullCard = screen.getByRole("region", { name: "Dung lượng lưu trữ tổ chức" });
    expect(fullCard).toHaveClass("storage-quota-card--full");
    expect(within(fullCard).getByText(/Tổng dung lượng tệp gốc đã tải lên/i)).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Mức sử dụng dung lượng lưu trữ" })).toHaveAttribute("aria-valuenow", "2");
    expect(screen.getByText("10 MB")).toBeInTheDocument();
    expect(screen.getByText("2 MB")).toBeInTheDocument();
    expect(screen.getByText("488 MB")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText(/chỉ tệp gốc tải lên/i)).toBeInTheDocument();

    // Verify first heading inside <main> is the page's <h1> (no <h2> precedes <h1>).
    const headings = within(screen.getByRole("main")).getAllByRole("heading");
    expect(headings[0].tagName).toBe("H1");

    await user.click(screen.getByRole("button", { name: "Mở menu điều hướng" }));
    await user.click(screen.getByRole("link", { name: "Tài liệu" }));
    await screen.findByRole("heading", { name: "Tài liệu" });
    const compactCard = screen.getByRole("region", { name: "Dung lượng lưu trữ tổ chức" });
    expect(compactCard).toHaveClass("storage-quota-card--compact");
    expect(within(compactCard).queryByText(/Tổng dung lượng tệp gốc đã tải lên/i)).not.toBeInTheDocument();
    expect(within(compactCard).getByText("12 MB / 500 MB")).toBeInTheDocument();
  });

  it.each(["lecturer", "student"] as const)("AC-02: hides card and makes 0 /storage requests for %s", async (restrictedRole) => {
    role = restrictedRole;
    renderApp(<App />, restrictedRole === "lecturer" ? "/workspace/dashboard" : "/workspace/documents");
    await selectTenant();
    await screen.findByRole("heading", { name: restrictedRole === "lecturer" ? "Tổng quan" : "Tài liệu" });
    expect(screen.queryByRole("region", { name: "Dung lượng lưu trữ tổ chức" })).not.toBeInTheDocument();
    expect(storageRequests).toHaveLength(0);
  });

  it("AC-04: renders warning (>=80%), full (100%), over-quota, and empty (0 B) states accurately", async () => {
    storagePayload = storageUsageWarning;
    const view1 = renderApp(<App />, "/workspace/dashboard");
    await selectTenant();
    await screen.findByText("420 MB / 500 MB");
    const warningCard = screen.getByRole("region", { name: "Dung lượng lưu trữ tổ chức" });
    expect(within(warningCard).getByRole("status")).toHaveTextContent(/sắp đầy/i);
    view1.unmount();

    storagePayload = {
      ...storageUsage,
      usedBytes: storageUsage.limitBytes,
      reservedBytes: 0,
      allocatedBytes: storageUsage.limitBytes,
      remainingBytes: 0,
      overQuota: false,
    };
    const viewFull = renderApp(<App />, "/workspace/dashboard");
    await selectTenant();
    await screen.findByText("500 MB / 500 MB");
    expect(screen.getByText("100% · Đã đầy")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/dùng hết hạn mức dung lượng/i);
    viewFull.unmount();

    storagePayload = storageUsageOverQuota;
    const view2 = renderApp(<App />, "/workspace/dashboard");
    await selectTenant();
    await screen.findByText("600 MB / 500 MB");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
    expect(screen.getByRole("alert")).toHaveTextContent(/vượt hạn mức dung lượng/i);
    view2.unmount();

    storagePayload = storageUsageEmpty;
    renderApp(<App />, "/workspace/dashboard");
    await selectTenant();
    await screen.findByText("0 B / 500 MB");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
  });

  it("AC-05: renders tenant-wide storage card even when /courses fails with 503", async () => {
    coursesStatus = 503;
    renderApp(<App />, "/workspace/dashboard");
    await selectTenant();
    await screen.findByText("12 MB / 500 MB");
    expect(screen.getByRole("region", { name: "Dung lượng lưu trữ tổ chức" })).toBeInTheDocument();
  });

  it("AC-05: keeps snapshot without redundant refetch on course switch, switches cleanly across tenants, and supports manual refresh", async () => {
    const { user } = renderApp(<App />, "/workspace/dashboard");
    await selectTenant(tenantId);
    await screen.findByText("12 MB / 500 MB");
    expect(storageRequests).toHaveLength(1);
    expect(storageRequests[0].search).toBe("");

    // Select a course filter: storage quota is tenant-wide, so no redundant /storage refetch occurs.
    fireEvent.change(await screen.findByLabelText("Môn học", { selector: "select" }), { target: { value: courseId } });
    await screen.findByText("12 MB / 500 MB");
    expect(storageRequests).toHaveLength(1);

    // Manual refresh triggers fresh fetch.
    await user.click(screen.getByRole("button", { name: "Làm mới" }));
    await waitFor(() => expect(storageRequests).toHaveLength(2));

    // Switch tenant fetches second tenant's storage.
    storagePayload = { ...storageUsageEmpty, tenantId: secondTenantId };
    await selectTenant(secondTenantId);
    await screen.findByText("0 B / 500 MB");
    expect(storageRequests.at(-1)?.pathname).toBe(`/api/v1/tenants/${secondTenantId}/storage`);
  });

  it("AC-06: handles 403 FEATURE_DISABLED, 403 ACCESS_DENIED, 503 STORAGE_* with retry without logout, and 401 SESSION_INVALID with revalidate", async () => {
    storageStatus = 403;
    storageErrorCode = "FEATURE_DISABLED";
    const view1 = renderApp(<App />, "/workspace/dashboard");
    await selectTenant();
    await screen.findByText(/chưa được bật cho tổ chức này/i);
    expect(screen.getByRole("button", { name: "Làm mới" })).toBeDisabled();
    expect(authReads).toBe(1);
    view1.unmount();

    storageStatus = 403;
    storageErrorCode = "ACCESS_DENIED";
    const viewDenied = renderApp(<App />, "/workspace/dashboard");
    await selectTenant();
    await screen.findByText(/không có quyền xem thông tin dung lượng/i);
    expect(screen.getByRole("button", { name: "Làm mới" })).toBeDisabled();
    expect(authReads).toBe(2);
    viewDenied.unmount();

    storageStatus = 503;
    storageErrorCode = "STORAGE_ACCOUNT_NOT_READY";
    const { user, unmount: unmount2 } = renderApp(<App />, "/workspace/dashboard");
    await selectTenant();
    await screen.findByText(/chưa được khởi tạo/i);
    expect(screen.getByRole("button", { name: "Làm mới" })).toBeDisabled();
    expect(authReads).toBe(3); // 1 initial mount per renderApp, never revalidated on 503
    storageStatus = 200;
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    await screen.findByText("12 MB / 500 MB");
    unmount2();

    storageStatus = 401;
    storageErrorCode = "SESSION_INVALID";
    renderApp(<App />, "/workspace/dashboard");
    await selectTenant();
    await waitFor(() => expect(authReads).toBeGreaterThanOrEqual(5));
  });
});
