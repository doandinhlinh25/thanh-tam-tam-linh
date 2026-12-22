import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "../../../app/App";
import { renderApp } from "../../../test/renderApp";
import { account } from "../../../test/authFixtures";
import { coursePage, dashboard, document, failure, pageOf, secondTenantId, shared, tenant, tenantId, tenantPage } from "../../../test/workspaceFixtures";

const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
let documentStatus: number;
let documentRequests: URL[];
let authReads: number;
let deferred: { signal?: AbortSignal | null; resolve: (value: Response) => void } | undefined;
beforeEach(() => {
  vi.stubEnv("VITE_REAL_AUTH_ENABLED", "true"); vi.stubEnv("VITE_DOCUMENT_READS_ENABLED", "true");
  documentStatus = 200; documentRequests = []; authReads = 0; deferred = undefined;
  vi.stubGlobal("fetch", vi.fn(async (input: URL, init: RequestInit) => {
    const url = new URL(input), path = url.pathname;
    if (path.endsWith("/me")) { authReads++; return response({ code: "success", account }); }
    if (path.endsWith("/csrf")) return response({ code: "success", csrfToken: "test-csrf" });
    if (path === "/api/v1/tenants") return response(shared(tenantPage([tenant, { ...tenant, id: secondTenantId, name: "Tổ chức thứ hai" }])));
    if (path.endsWith("/courses")) return response(shared(path.includes(secondTenantId) ? coursePage([]) : coursePage()));
    if (path.endsWith("/dashboard")) return response({ code: "success", data: dashboard });
    if (path.endsWith("/documents")) {
      documentRequests.push(url);
      if (url.searchParams.get("q") === "late") return new Promise<Response>(resolve => { deferred = { resolve, signal: init.signal }; });
      if (documentStatus !== 200) return response(failure(documentStatus === 401 ? "SESSION_INVALID" : documentStatus === 403 ? "ACCESS_DENIED" : "DEPENDENCY_UNAVAILABLE"), documentStatus);
      const items = path.includes(secondTenantId) || url.searchParams.has("q") ? [] : [document];
      return response(shared(pageOf(items, Number(url.searchParams.get("page")), items.length ? 21 : 0)));
    }
    throw new Error(`Unexpected test path: ${path}`);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const selectTenant = async () => { fireEvent.change(await screen.findByLabelText("Tổ chức", { selector: "select" }), { target: { value: tenantId } }); };

it("disabled slice makes no workspace requests", async () => {
  vi.stubEnv("VITE_DOCUMENT_READS_ENABLED", "false");
  renderApp(<App />, "/workspace/documents");
  expect(screen.getByText("Chức năng tài liệu chưa được bật.")).toBeInTheDocument();
  await waitFor(() => expect(authReads).toBe(1));
  expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes("/tenants"))).toBe(false);
});
it("anonymous and demo users never load workspace data", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => response({ code: "error", message: "No session" }, 401)));
  const view = renderApp(<App />, "/workspace/documents");
  await screen.findByRole("heading", { name: "Đăng nhập", level: 1 });
  expect(vi.mocked(fetch).mock.calls.every(([url]) => String(url).endsWith("/auth/me"))).toBe(true);
  view.unmount(); vi.mocked(fetch).mockClear();
  renderApp(<App />, "/demo/login");
  await screen.findByRole("button", { name: /Sinh viên/ });
  expect(fetch).not.toHaveBeenCalled();
});
it("server search/status reset pagination without retaining stale rows", async () => {
  const { user } = renderApp(<App />, "/workspace/documents"); await selectTenant();
  await screen.findByText(document.fileName);
  await user.click(screen.getByRole("button", { name: "Trang sau" }));
  await waitFor(() => expect(documentRequests.at(-1)?.searchParams.get("page")).toBe("2"));
  await user.type(screen.getByRole("searchbox", { name: "Tìm theo tên tài liệu" }), "giáo trình");
  await user.click(screen.getByRole("button", { name: "Tìm kiếm" }));
  await screen.findByText("Không tìm thấy tài liệu");
  expect(documentRequests.at(-1)?.searchParams.get("q")).toBe("giáo trình");
  expect(documentRequests.at(-1)?.searchParams.get("page")).toBe("1");
  fireEvent.change(screen.getByRole("combobox", { name: "Lọc theo trạng thái" }), { target: { value: "failed" } });
  await waitFor(() => expect(documentRequests.at(-1)?.searchParams.get("status")).toBe("failed"));
  expect(screen.queryByText(document.fileName)).not.toBeInTheDocument();
});
it("restores a selected organization from the URL without requiring a second selection", async () => {
  renderApp(<App />, `/workspace/documents?tenantId=${tenantId}`);
  await screen.findByText(document.fileName);
  expect(screen.getByLabelText("Tổ chức", { selector: "select" })).toHaveValue(tenantId);
});
it("preserves tenantId when /workspace redirects to the default workspace route", async () => {
  renderApp(<App />, `/workspace?tenantId=${tenantId}`);
  await screen.findByText(/Báo cáo chưa đầy đủ/);
  expect(screen.getByLabelText("Tổ chức", { selector: "select" })).toHaveValue(tenantId);
});
it("clears an unauthorized or unknown tenantId from the URL without rendering tenant data", async () => {
  renderApp(<App />, "/workspace/documents?tenantId=000000000000000000000000");
  await screen.findByText("Chọn tổ chức để xem tài liệu và báo cáo.");
  expect(screen.getByLabelText("Tổ chức", { selector: "select" })).toHaveValue("");
  expect(screen.queryByText(document.fileName)).not.toBeInTheDocument();
});
it("keeps the role navigation visible and opens it as a drawer on small screens", async () => {
  const { user } = renderApp(<App />, `/workspace/documents?tenantId=${tenantId}`);
  await screen.findByText(document.fileName);
  expect(screen.getByRole("link", { name: "Tổng quan" })).toHaveAttribute("href", `/workspace/dashboard?tenantId=${tenantId}`);
  expect(screen.getByRole("link", { name: "Tài liệu" })).toHaveAttribute("aria-current", "page");
  const menu = screen.getByRole("button", { name: "Mở menu điều hướng" });
  await user.click(menu);
  expect(menu).toHaveAttribute("aria-expanded", "true");
  await user.keyboard("{Escape}");
  expect(menu).toHaveAttribute("aria-expanded", "false");
});
it("tenant switch aborts old reads and ignores their late completion", async () => {
  const { user } = renderApp(<App />, "/workspace/documents"); await selectTenant(); await screen.findByText(document.fileName);
  await user.type(screen.getByRole("searchbox"), "late"); await user.click(screen.getByRole("button", { name: "Tìm kiếm" }));
  await waitFor(() => expect(deferred).toBeDefined());
  fireEvent.change(screen.getByLabelText("Tổ chức", { selector: "select" }), { target: { value: secondTenantId } });
  await waitFor(() => expect(deferred?.signal?.aborted).toBe(true));
  await act(async () => deferred!.resolve(response(shared(pageOf()))));
  await screen.findByText("Không tìm thấy tài liệu");
  expect(screen.queryByText(document.fileName)).not.toBeInTheDocument();
});
it("a structured SESSION_INVALID revalidates Auth and cancels scoped data", async () => {
  documentStatus = 401;
  renderApp(<App />, "/workspace/documents"); await selectTenant();
  await waitFor(() => expect(authReads).toBe(2));
  await waitFor(() => expect(documentRequests.length).toBeGreaterThanOrEqual(2));
  await screen.findByLabelText("Tổ chức", { selector: "select" });
  expect(screen.queryByText(document.fileName)).not.toBeInTheDocument();
  expect(documentRequests.every(request => request.pathname.includes(tenantId))).toBe(true);
});
it.each([403, 503])("HTTP %d keeps session, hides data and allows explicit retry", async status => {
  documentStatus = status;
  const { user } = renderApp(<App />, "/workspace/documents"); await selectTenant();
  await screen.findByRole("alert");
  expect(screen.queryByText(document.fileName)).not.toBeInTheDocument();
  expect(screen.queryByText("Synthetic upstream message")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Đăng xuất" })).toBeInTheDocument();
  expect(authReads).toBe(1);
  const before = documentRequests.length;
  documentStatus = 200;
  await user.click(screen.getByRole("button", { name: "Thử lại" }));
  await screen.findByText(document.fileName);
  expect(documentRequests.length).toBe(before + 1);
});
it("partial dashboard renders unavailable metrics and opens recent documents", async () => {
  const { user } = renderApp(<App />, "/workspace/dashboard"); await selectTenant();
  await screen.findByText(/Báo cáo chưa đầy đủ/);
  expect(screen.getAllByText("Chưa có dữ liệu")).toHaveLength(2);
  expect(screen.getByText("Chưa có dữ liệu đánh giá AI.")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: document.fileName }));
  await screen.findByRole("dialog", { name: "Chi tiết tài liệu" });
  expect(documentRequests.length).toBeGreaterThan(0);
});
