import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "../../../app/App";
import { renderApp } from "../../../test/renderApp";
import { account } from "../../../test/authFixtures";
import { courseId, coursePage, failure, secondTenantId, shared, tenant, tenantId, tenantPage } from "../../../test/workspaceFixtures";
import { deleted, deleting, pdf, pdfBytes, personalPage, personalRoot, workerOff } from "../../../test/personalFixtures";

const path = "/workspace/personal-documents";
const ok = (body: unknown, status = 200) => Response.json(shared(body), { status });
const fail = (status: number, code: string) => Response.json(failure(code), { status });
const button = (name: string) => screen.getByRole("button", { name });
const second = { ...tenant, id: secondTenantId, code: "TT2" };
const file = new File([pdfBytes], pdf.fileName, { type: pdf.contentType });
const filePicker = () => screen.getByLabelText("Chọn tệp PDF hoặc DOCX");
const select = async (id = tenantId) => fireEvent.change(await screen.findByLabelText("Tổ chức", { selector: "select" }), { target: { value: id } });
const enter = async () => {
  const view = renderApp(<App />, path);
  await select(); await screen.findByText(pdf.fileName);
  return view;
};
const list = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>();
const post = vi.fn<(init: RequestInit) => Promise<Response>>();
const remove = vi.fn<() => Promise<Response>>();
const check = vi.fn<() => Promise<Response>>();
const courses = vi.fn<() => Promise<Response>>();
const tenants = vi.fn<() => Promise<Response>>();
let userId: string;
let reads: number;

beforeEach(() => {
  vi.stubEnv("VITE_REAL_AUTH_ENABLED", "true"); vi.stubEnv("VITE_PERSONAL_DOCUMENTS_ENABLED", "true");
  vi.stubEnv("VITE_DOCUMENT_READS_ENABLED", "false");
  userId = account.id; reads = 0;
  list.mockReset().mockImplementation(async (_, init) => ok(personalPage(new Headers(init.headers).get("X-Tenant-Id") === tenantId ? [pdf] : [])));
  post.mockReset().mockImplementation(async () => ok(pdf, 202));
  remove.mockReset().mockImplementation(async () => ok(deleting, 202));
  check.mockReset().mockImplementation(async () => ok(deleted));
  courses.mockReset().mockImplementation(async () => ok(coursePage()));
  tenants.mockReset().mockImplementation(async () => ok(tenantPage([tenant, second])));
  vi.stubGlobal("fetch", vi.fn(async (url: URL, init: RequestInit) => {
    const route = url.pathname;
    if (route.endsWith("/auth/me")) { reads++; return Response.json({ code: "success", account: { ...account, id: userId } }); }
    if (route.endsWith("/auth/csrf")) return Response.json({ code: "success", csrfToken: "fixture-csrf-" + reads });
    if (route === "/api/v1/tenants") return tenants();
    if (route.endsWith("/courses")) return courses();
    if (route === personalRoot) return init.method === "POST" ? post(init) : list(url, init);
    if (route === personalRoot + "/" + pdf.id) return init.method === "DELETE" ? remove() : ok(pdf);
    if (route.endsWith("/processing")) return ok(workerOff);
    if (route.endsWith("/deletion")) return check();
    throw new Error("Unexpected fixture request " + route);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it.each(["VITE_PERSONAL_DOCUMENTS_ENABLED", "VITE_REAL_AUTH_ENABLED"])("keeps the route closed without %s", async flag => {
  vi.stubEnv(flag, "false"); renderApp(<App />, path);
  await screen.findByText("Thư viện cá nhân chưa được bật.");
  expect(tenants).not.toHaveBeenCalled(); expect(list).not.toHaveBeenCalled();
});

it.each(["student", "lecturer", "tenant_admin", "tenant_owner"])("allows %s to enter from account without enabling courses", async role => {
  tenants.mockResolvedValueOnce(ok(tenantPage([{ ...tenant, role }])));
  const { user } = renderApp(<App />, "/account");
  await user.click(await screen.findByRole("link", { name: "Tài liệu" }));
  // With course documents off, "Tài liệu" opens the personal library directly (no tabs).
  await screen.findByText("Chọn tổ chức để mở thư viện cá nhân.");
  expect(list).not.toHaveBeenCalled();
  await select(); await screen.findByText(pdf.fileName);
  expect(screen.queryByRole("link", { name: /^(Tổng quan|Phản hồi)$/ })).toBeNull();
  expect(screen.getByRole("link", { name: "Tài liệu" })).toHaveAttribute("href", expect.stringMatching(/^\/workspace\/personal-documents/));
  // The course list is read only to offer and name labels; the library itself is not filtered by course.
  expect(list.mock.calls[0][0].searchParams.has("courseId")).toBe(false);
});

it("waits for tenant selection on page two and uses only its scope", async () => {
  tenants.mockResolvedValueOnce(ok({ tenants: [tenant], pagination: { page: 1, limit: 20, total: 21, totalPages: 2 } }))
    .mockResolvedValueOnce(ok({ tenants: [second], pagination: { page: 2, limit: 20, total: 21, totalPages: 2 } }));
  const { user } = renderApp(<App />, path);
  await user.click(await screen.findByRole("button", { name: "Trang sau" }));
  await screen.findByRole("option", { name: /TT2/ }); expect(list).not.toHaveBeenCalled();
  await select(secondTenantId); await screen.findByText("Chưa có tệp cá nhân");
  expect(list.mock.calls[0][1].headers).toEqual({ "X-Tenant-Id": secondTenantId });
});

it.each(["error", "empty", "pending"])("keeps unlabelled upload usable with %s course lookup", async mode => {
  if (mode === "pending") courses.mockReturnValueOnce(new Promise(() => {}));
  else courses.mockResolvedValueOnce(mode === "empty" ? ok(coursePage([])) : fail(503, "DEPENDENCY_UNAVAILABLE"));
  const { user } = await enter();
  await waitFor(() => expect(courses).toHaveBeenCalledTimes(1));
  await user.upload(filePicker(), file); await user.click(button("Tải lên"));
  await screen.findByText("Mở tệp vừa tải");
  expect(post).toHaveBeenCalledTimes(1);
  expect((post.mock.calls[0][0].body as FormData).has("courseId")).toBe(false);
});

it("only removes a rejected label after an explicit choice and sends a new key", async () => {
  post.mockResolvedValueOnce(fail(403, "ACCESS_DENIED"));
  const { user } = await enter();
  const picker = await screen.findByRole("combobox", { name: "Nhãn môn học (không bắt buộc)" });
  await waitFor(() => expect(picker).toBeEnabled());
  await user.selectOptions(picker, courseId);
  await user.upload(filePicker(), file); await user.click(button("Tải lên"));
  await screen.findByText(/Nhãn môn không còn khả dụng/);
  expect(post).toHaveBeenCalledTimes(1);
  await user.click(button("Bỏ nhãn")); await user.click(button("Tải lên"));
  await screen.findByText("Mở tệp vừa tải");
  const [[one], [two]] = post.mock.calls;
  expect((one.body as FormData).get("courseId")).toBe(courseId);
  expect((two.body as FormData).has("courseId")).toBe(false);
  expect(new Headers(one.headers).get("Idempotency-Key")).not.toBe(new Headers(two.headers).get("Idempotency-Key"));
});

it.each([[400, /Dữ liệu chưa hợp lệ/], [413, /vượt giới hạn/], [415, /không đúng định dạng/]] as const)("allows reselection on HTTP %i without false success", async (status, message) => {
  post.mockResolvedValueOnce(fail(status, "DOCUMENT_UPLOAD_INVALID"));
  const { user } = await enter(); await user.upload(filePicker(), file); await user.click(button("Tải lên"));
  await screen.findByText(message);
  expect(filePicker()).toHaveAttribute("aria-invalid", "true");
  expect(screen.queryByText("Mở tệp vừa tải")).toBeNull(); expect(screen.queryByText("Synthetic upstream message")).toBeNull();
});

it("keeps file and key across uncertain writes, refreshes CSRF, and only retries on request", async () => {
  post.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(fail(409, "UPLOAD_IN_PROGRESS"))
    .mockResolvedValueOnce(fail(503, "DOCUMENT_STORAGE_UNAVAILABLE")).mockResolvedValueOnce(fail(403, "CSRF_INVALID"));
  const { user } = await enter(); await user.upload(filePicker(), file); await user.click(button("Tải lên"));
  for (const [index, text] of [/Chưa xác nhận được kết quả/, /Máy chủ đang lưu/, /Kho tệp tạm thời/].entries()) {
    await screen.findByText(text); expect(post).toHaveBeenCalledTimes(index + 1); await user.click(button("Thử lại cùng lượt tải"));
  }
  await waitFor(() => expect(tenants).toHaveBeenCalledTimes(2));
  await screen.findByText("Thử lại cùng lượt tải"); expect(post).toHaveBeenCalledTimes(4);
  list.mockResolvedValueOnce(fail(500, "DOCUMENT_INTERNAL_ERROR"));
  await user.click(button("Thử lại cùng lượt tải")); await screen.findByText(/Không thể tải dữ liệu/);
  await user.click(button("Mở tệp vừa tải")); await screen.findByText(/trợ lý AI chưa đọc được/);
  expect(post).toHaveBeenCalledTimes(5);
  expect(new Set(post.mock.calls.map(([init]) => new Headers(init.headers).get("Idempotency-Key"))).size).toBe(1);
  expect(new Headers(post.mock.calls[4][0].headers).get("X-CSRF-Token")).toBe("fixture-csrf-2");
  for (const [init] of post.mock.calls) expect((init.body as FormData).get("file")).toBe(file);
});

it.each(["IDEMPOTENCY_CONFLICT", "IDEMPOTENCY_KEY_RETIRED", "UPLOAD_CONFLICT"])("retires %s instead of retrying", async code => {
  post.mockResolvedValueOnce(fail(409, code));
  const { user } = await enter(); await user.upload(filePicker(), file); await user.click(button("Tải lên"));
  await screen.findByText(/Lượt tải cũ đã đóng/);
  expect(screen.queryByText("Thử lại cùng lượt tải")).toBeNull(); expect(filePicker()).toBeEnabled();
});

it("cancels tenant-scoped reads and ignores a delayed late response", async () => {
  const { user } = await enter(); let finish!: (value: Response) => void;
  list.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await user.type(screen.getByRole("searchbox"), "late{Enter}");
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  await user.selectOptions(screen.getByLabelText("Tổ chức"), secondTenantId);
  await screen.findByText("Chưa có tệp cá nhân");
  expect(list.mock.calls[1][1].signal?.aborted).toBe(true);
  await act(async () => finish(ok(personalPage([pdf]))));
  expect(screen.queryByText(pdf.fileName)).toBeNull();
});

it("discards a pending upload when account identity changes during a recheck", async () => {
  const { user } = await enter(); await user.upload(filePicker(), file);
  userId = "second-account"; fireEvent(document, new Event("visibilitychange"));
  await screen.findByText("Chọn tổ chức để mở thư viện cá nhân.");
  expect(screen.queryByText(pdf.fileName)).toBeNull(); expect(post).not.toHaveBeenCalled(); expect(list).toHaveBeenCalledTimes(1);
});

it("recovers an interrupted deletion check after revalidation without resending DELETE", async () => {
  const { user } = await enter(); remove.mockReturnValueOnce(new Promise(() => {}));
  await user.click(button("Xóa " + pdf.fileName)); await user.click(button("Xác nhận xóa"));
  await screen.findByText(/Đang xác minh yêu cầu xóa/);
  fireEvent(document, new Event("visibilitychange"));
  await user.click(await screen.findByRole("button", { name: "Kiểm tra dọn tệp" }));
  await screen.findByText(/Đã dọn bản gốc/);
  expect(remove).toHaveBeenCalledTimes(1); expect(check).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("button", { name: "Xem " + pdf.fileName })).toBeNull();
});

it("does not restore a hidden file after a failed deletion check and tracks blocked cleanup", async () => {
  const { user } = await enter(); remove.mockRejectedValueOnce(new Error("offline"));
  check.mockResolvedValueOnce(fail(404, "RESOURCE_NOT_FOUND")).mockResolvedValueOnce(ok(deleting))
    .mockResolvedValueOnce(fail(503, "DEPENDENCY_UNAVAILABLE"))
    .mockResolvedValueOnce(ok({ ...deleting, cleanup: { status: "BLOCKED", failures: 20, nextRetryAt: null } }));
  await user.click(button("Xóa " + pdf.fileName)); await user.click(button("Xác nhận xóa"));
  await screen.findByText(/Chưa xác nhận được kết quả xóa/);
  expect(check).toHaveBeenCalledTimes(1);
  for (const message of [/đang dọn bản gốc/, /Dịch vụ tạm thời/, /Chưa dọn được/, /Đã dọn bản gốc/]) {
    await user.click(button("Kiểm tra dọn tệp")); await screen.findByText(message);
    expect(screen.queryByRole("button", { name: "Xem " + pdf.fileName })).toBeNull();
  }
  expect(remove).toHaveBeenCalledTimes(1); expect(check).toHaveBeenCalledTimes(5);
});

it("stops the personal feature when the server returns FEATURE_DISABLED", async () => {
  list.mockResolvedValueOnce(fail(403, "FEATURE_DISABLED"));
  renderApp(<App />, path); await select(); await screen.findByText("Thư viện cá nhân đang đóng. Vui lòng thử lại sau.");
  expect(list).toHaveBeenCalledTimes(1); expect(screen.queryByText("Tải tệp lên")).toBeNull();
});

it.each(["empty", "error", "pending"])("does not read files while the organization list is %s", async mode => {
  if (mode === "pending") tenants.mockReturnValueOnce(new Promise(() => {}));
  else tenants.mockResolvedValueOnce(mode === "empty" ? ok(tenantPage([])) : fail(503, "DEPENDENCY_UNAVAILABLE"));
  renderApp(<App />, path);
  await screen.findByText(mode === "pending" ? /Đang tải tổ chức/ : mode === "empty" ? "Chưa có tổ chức" : /Dịch vụ tạm thời/);
  expect(list).not.toHaveBeenCalled(); expect(courses).not.toHaveBeenCalled();
});

it("returns to page one after deleting the only row on page two without polling a finished cleanup", async () => {
  const first = Array.from({ length: 20 }, (_, i) => ({ ...pdf,
    id: pdf.id.slice(0, -3) + String(i).padStart(3, "0"), fileName: "Tệp " + i + ".pdf",
  }));
  list.mockResolvedValueOnce(ok(personalPage(first, 1, 21))).mockResolvedValueOnce(ok(personalPage([pdf], 2, 21)))
    .mockResolvedValueOnce(ok(personalPage([], 2, 20))).mockResolvedValueOnce(ok(personalPage(first, 1, 20)));
  remove.mockResolvedValueOnce(ok(deleted));
  const { user } = renderApp(<App />, path); await select();
  await screen.findByText("21 tệp · Trang 1 / 2");
  expect(screen.getAllByRole("listitem")).toHaveLength(20);
  await user.click(button("Trang sau"));
  await user.click(await screen.findByRole("button", { name: "Xóa " + pdf.fileName }));
  await user.click(button("Xác nhận xóa"));
  await screen.findByText("20 tệp · Trang 1 / 1");
  expect(list.mock.calls.map(([url]) => url.searchParams.get("page"))).toEqual(["1", "2", "2", "1"]);
  expect(remove).toHaveBeenCalledTimes(1); expect(check).not.toHaveBeenCalled();
  expect(button("Trang sau")).toBeDisabled();
});

it("filters by all four states and clears a Vietnamese search including punctuation on reset", async () => {
  const { user } = await enter();
  list.mockImplementation(async () => ok(personalPage([])));
  const search = screen.getByRole("searchbox");
  await user.type(search, "  Đề & #1?  {Enter}");
  await screen.findByText("Không tìm thấy tệp");
  for (const state of ["pending", "processing", "completed", "failed"]) {
    await user.selectOptions(screen.getByLabelText("Lọc theo trạng thái"), state);
    await screen.findByText("Không tìm thấy tệp");
    const query = list.mock.calls.at(-1)![0].searchParams;
    expect(query.get("q")).toBe("Đề & #1?"); expect(query.get("status")).toBe(state);
  }
  await user.click(button("Đặt lại")); await screen.findByText("Chưa có tệp cá nhân");
  expect(search).toHaveValue(""); expect(search).toHaveAttribute("maxlength", "100");
  expect(Array.from(list.mock.calls.at(-1)![0].searchParams.keys())).toEqual(["page", "pageSize"]);
});

it("aborts a dispatched upload and ignores its late success when the user switches organizations", async () => {
  let finish!: (response: Response) => void;
  post.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const { user } = await enter(); await user.upload(filePicker(), file); await user.click(button("Tải lên"));
  await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  await user.selectOptions(screen.getByLabelText("Tổ chức"), secondTenantId);
  await screen.findByText("Chưa có tệp cá nhân");
  expect(post.mock.calls[0][0].signal?.aborted).toBe(true);
  await act(async () => finish(ok(pdf, 202)));
  expect(screen.queryByText("Mở tệp vừa tải")).toBeNull(); expect(screen.queryByText(pdf.fileName)).toBeNull();
  expect(post).toHaveBeenCalledTimes(1);
});

it("requires a new scope after a 401 on upload without replaying the write", async () => {
  post.mockResolvedValueOnce(fail(401, "SESSION_INVALID"));
  const { user } = await enter(); await user.upload(filePicker(), file); await user.click(button("Tải lên"));
  await screen.findByText("Chọn tổ chức để mở thư viện cá nhân.");
  expect(reads).toBe(2); expect(post).toHaveBeenCalledTimes(1); expect(list).toHaveBeenCalledTimes(1);
  await select(); await screen.findByText(pdf.fileName);
  expect(filePicker()).toBeEnabled(); expect(post).toHaveBeenCalledTimes(1);
});
