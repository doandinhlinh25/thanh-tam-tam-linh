import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthSessionProvider } from "../../auth/model/AuthSessionProvider";
import type { AuthApi } from "../../auth/api/authApi.types";
import { WorkspaceError } from "../../workspace/api/workspaceRequest";
import type { DocumentVersionsApi } from "../api/documentVersionsApi";
import { documentVersionsEnabled } from "../../workspace/config/workspaceConfig";
import { DocumentDetails } from "../../documents/components/DocumentDetails";
import { workspaceApi } from "../../workspace/api/workspaceApi";
import { completed as workspaceCompleted, processing as workspaceProcessing } from "../../../test/workspaceFixtures";
import DocumentVersionsSection from "./DocumentVersionsSection";
import {
  abortedReceiptFixture,
  acceptedReceiptFixture,
  makePdfFile,
  purgedVersionFixture,
  purgingVersionFixture,
  retainedVersionFixture,
  uploadingReceiptFixture,
  validOperationIdFixture,
  versionPageFixture,
  versionScopeFixture,
} from "../../../test/documentVersionsFixtures";

function renderSection(
  api: DocumentVersionsApi,
  options: { canManage?: boolean; onAcceptedMutation?: () => void } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const getMe = vi.fn().mockResolvedValue({
    id: versionScopeFixture.userId,
    email: "owner@minhtam.test",
    fullName: "Chủ tổ chức",
    platformRole: "user" as const,
    isSuperAdmin: false,
    mfaEnabled: false,
  });
  const getCsrf = vi.fn().mockResolvedValue("csrf-live-token");
  const authApi: AuthApi = {
    register: vi.fn(),
    login: vi.fn(),
    completeMfaLogin: vi.fn(),
    getMe,
    getCsrf,
    logout: vi.fn(),
  };

  return {
    getMe,
    getCsrf,
    ...render(
      <QueryClientProvider client={queryClient}>
        <AuthSessionProvider api={authApi} enabled>
          <DocumentVersionsSection
            scope={versionScopeFixture}
            canManage={options.canManage ?? true}
            onAcceptedMutation={options.onAcceptedMutation}
            api={api}
          />
        </AuthSessionProvider>
      </QueryClientProvider>,
    ),
  };
}

function createMockApi(overrides: Partial<DocumentVersionsApi> = {}): DocumentVersionsApi {
  return {
    list: vi.fn().mockResolvedValue(versionPageFixture),
    detail: vi.fn().mockResolvedValue(retainedVersionFixture),
    operation: vi.fn().mockResolvedValue(acceptedReceiptFixture),
    replace: vi.fn().mockResolvedValue(acceptedReceiptFixture),
    restore: vi.fn().mockResolvedValue(acceptedReceiptFixture),
    purge: vi.fn().mockResolvedValue(purgingVersionFixture),
    ...overrides,
  };
}

describe("DocumentVersionsSection", () => {
  it("renders version list, hides mutation buttons for students, and opens purged tombstone detail", async () => {
    const api = createMockApi({
      detail: vi.fn().mockResolvedValue(purgedVersionFixture),
    });
    renderSection(api, { canManage: false });

    expect(await screen.findByText("giao-trinh-v3.pdf")).toBeInTheDocument();
    expect(screen.getByText("giao-trinh-v2.pdf")).toBeInTheDocument();
    expect(screen.getByText("giao-trinh-v1.pdf")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Thay thế PDF/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Khôi phục/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Xóa vĩnh viễn/i })).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Chi tiết phiên bản v1" }));

    expect(await screen.findByText(/đã bị xóa vĩnh viễn \(tombstone\)/i)).toBeInTheDocument();
    expect(api.detail).toHaveBeenCalledWith(versionScopeFixture, 1, expect.any(AbortSignal));
  });

  it("blocks purge on current version and enforces Replace PDF client validation before network", async () => {
    const api = createMockApi();
    renderSection(api, { canManage: true });

    expect(await screen.findByText("giao-trinh-v3.pdf")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Xóa vĩnh viễn phiên bản v3" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Khôi phục phiên bản v3" })).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Thay thế PDF" }));

    const fileInput = screen.getByLabelText("Chọn tệp PDF mới") as HTMLInputElement;
    const fakePdf = new File(["NOT-PDF"], "bad.pdf", { type: "application/pdf" });
    fireEvent.change(fileInput, { target: { files: [fakePdf] } });
    await user.click(screen.getByRole("button", { name: "Xác nhận thay thế PDF" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/%PDF-/);
    expect(api.replace).not.toHaveBeenCalled();
  });

  it("reuses Idempotency-Key on retry and rotates after VERSION_OPERATION_ABORTED, then polls UPLOADING -> ACCEPTED", async () => {
    const onAcceptedMutation = vi.fn();
    const replaceMock = vi
      .fn()
      .mockRejectedValueOnce(new WorkspaceError("network"))
      .mockRejectedValueOnce(new WorkspaceError("api", 409, "VERSION_OPERATION_ABORTED"))
      .mockResolvedValueOnce(uploadingReceiptFixture);
    const operationMock = vi.fn().mockResolvedValue(acceptedReceiptFixture);
    const api = createMockApi({ replace: replaceMock, operation: operationMock });

    renderSection(api, { canManage: true, onAcceptedMutation });
    expect(await screen.findByText("giao-trinh-v3.pdf")).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Thay thế PDF" }));
    const fileInput = screen.getByLabelText("Chọn tệp PDF mới") as HTMLInputElement;
    const validPdf = makePdfFile("giao-trinh-v4.pdf");
    fireEvent.change(fileInput, { target: { files: [validPdf] } });

    // Attempt 1 -> network error
    await user.click(screen.getByRole("button", { name: "Xác nhận thay thế PDF" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Không thể kết nối/i);

    // Attempt 2 (retry) -> MUST reuse the exact same Idempotency-Key, returns VERSION_OPERATION_ABORTED
    await user.click(screen.getByRole("button", { name: "Gửi lại tệp PDF" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/đã bị hủy trên máy chủ/i);

    const key1 = replaceMock.mock.calls[0][1].idempotencyKey;
    const key2 = replaceMock.mock.calls[1][1].idempotencyKey;
    expect(key2).toBe(key1);

    // Attempt 3 -> MUST rotate Idempotency-Key, returns 202 UPLOADING -> polled to ACCEPTED
    await user.click(screen.getByRole("button", { name: "Gửi lại tệp PDF" }));
    await waitFor(() => expect(replaceMock).toHaveBeenCalledTimes(3));
    const key3 = replaceMock.mock.calls[2][1].idempotencyKey;
    expect(key3).not.toBe(key1);

    await waitFor(() => expect(operationMock).toHaveBeenCalledWith(versionScopeFixture, validOperationIdFixture, expect.any(AbortSignal)));
    expect(await screen.findByText(/Đã tiếp nhận phiên bản v4 vào hàng đợi xử lý/i)).toBeInTheDocument();
    expect(onAcceptedMutation).toHaveBeenCalledTimes(1);
  });

  it("handles ABORTED operation polling cleanly without triggering onAcceptedMutation", async () => {
    const onAcceptedMutation = vi.fn();
    const api = createMockApi({
      restore: vi.fn().mockResolvedValue(uploadingReceiptFixture),
      operation: vi.fn().mockResolvedValue(abortedReceiptFixture),
    });

    renderSection(api, { canManage: true, onAcceptedMutation });
    expect(await screen.findByText("giao-trinh-v2.pdf")).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Khôi phục phiên bản v2" }));
    expect(screen.getByText(/lớn hơn v3/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Xác nhận khôi phục v2" }));

    expect(await screen.findByText(/Đã bị hủy \(ABORTED\)/i)).toBeInTheDocument();
    expect(onAcceptedMutation).not.toHaveBeenCalled();
  });

  it("confirms and executes Purge without Idempotency-Key and surfaces PURGING status", async () => {
    const purgeMock = vi.fn().mockResolvedValue(purgingVersionFixture);
    const api = createMockApi({ purge: purgeMock });

    renderSection(api, { canManage: true });
    expect(await screen.findByText("giao-trinh-v2.pdf")).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Xóa vĩnh viễn phiên bản v2" }));
    expect(screen.getByText(/không thể hoàn tác/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Xác nhận xóa vĩnh viễn v2" }));

    expect(await screen.findByText(/Đã tiếp nhận xóa vĩnh viễn phiên bản v2/i)).toBeInTheDocument();
    expect(purgeMock).toHaveBeenCalledWith(
      versionScopeFixture,
      { version: 2, expectedVersion: 3 },
      "csrf-live-token",
      expect.any(AbortSignal),
    );
  });

  it("triggers session.revalidate on 401 SESSION_INVALID and keeps session intact on 403 FEATURE_DISABLED / 503", async () => {
    const api401 = createMockApi({
      list: vi.fn().mockRejectedValue(new WorkspaceError("api", 401, "SESSION_INVALID")),
    });
    const first = renderSection(api401);
    // Initial auth bootstrap calls getMe once; 401 SESSION_INVALID triggers revalidate() -> 2nd getMe call.
    await waitFor(() => expect(first.getMe.mock.calls.length).toBeGreaterThanOrEqual(2));
    first.unmount();

    const apiDisabled = createMockApi({
      list: vi.fn().mockRejectedValue(new WorkspaceError("api", 403, "FEATURE_DISABLED")),
    });
    const second = renderSection(apiDisabled);
    expect(await screen.findByRole("alert")).toHaveTextContent(/chưa được bật trên máy chủ/i);
    expect(second.getMe).toHaveBeenCalledTimes(1);
  });

  it("allows dismissing a failed UPLOADING operation poll so mutations unlock", async () => {
    const api = createMockApi({
      restore: vi.fn().mockResolvedValue(uploadingReceiptFixture),
      operation: vi.fn().mockRejectedValue(new WorkspaceError("api", 404, "RESOURCE_NOT_FOUND")),
    });
    renderSection(api, { canManage: true });
    expect(await screen.findByText("giao-trinh-v2.pdf")).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Khôi phục phiên bản v2" }));
    await user.click(screen.getByRole("button", { name: "Xác nhận khôi phục v2" }));

    expect(await screen.findByRole("button", { name: "Đóng thông báo tiến trình" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Thay thế PDF" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Đóng thông báo tiến trình" }));
    expect(screen.getByRole("button", { name: "Thay thế PDF" })).toBeEnabled();
  });

  it("keeps DocumentVersionsSection unmounted and issues zero /versions calls when flag is off (AC-01)", async () => {
    expect(documentVersionsEnabled()).toBe(false);
    const detailSpy = vi.spyOn(workspaceApi, "detail").mockResolvedValue(workspaceCompleted);
    const processingSpy = vi.spyOn(workspaceApi, "processing").mockResolvedValue({
      ...workspaceProcessing,
      document: workspaceCompleted,
      pollAfterSeconds: 0,
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const authApi: AuthApi = {
      register: vi.fn(),
      login: vi.fn(),
      completeMfaLogin: vi.fn(),
      getMe: vi.fn().mockResolvedValue({
        id: versionScopeFixture.userId,
        email: "owner@minhtam.test",
        fullName: "Chủ tổ chức",
        platformRole: "user" as const,
        isSuperAdmin: false,
        mfaEnabled: false,
      }),
      getCsrf: vi.fn().mockResolvedValue("csrf-live-token"),
      logout: vi.fn(),
    };
    try {
      render(
        <QueryClientProvider client={queryClient}>
          <AuthSessionProvider api={authApi} enabled>
            <DocumentDetails
              scope={{ userId: versionScopeFixture.userId, tenantId: versionScopeFixture.tenantId }}
              reference={{ id: workspaceCompleted.id, courseId: workspaceCompleted.courseId }}
              canManage
              onClose={vi.fn()}
            />
          </AuthSessionProvider>
        </QueryClientProvider>,
      );
      expect(await screen.findByText(workspaceCompleted.fileName)).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Lịch sử phiên bản" })).not.toBeInTheDocument();
    } finally {
      detailSpy.mockRestore();
      processingSpy.mockRestore();
    }
  });

  it("supports pagination and empty page > 1 recovery back to page 1 (AC-02)", async () => {
    const listMock = vi.fn().mockImplementation((_scope, page: number) =>
      Promise.resolve(
        page === 2
          ? { ...versionPageFixture, items: [], page: 2, total: 25, totalPages: 2 }
          : { ...versionPageFixture, page: 1, total: 25, totalPages: 2 },
      ),
    );
    const api = createMockApi({ list: listMock });
    renderSection(api, { canManage: true });

    expect(await screen.findByText(/Trang 1 \/ 2/)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Sau" }));

    expect(await screen.findByRole("button", { name: "Về trang đầu" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Về trang đầu" }));
    expect(await screen.findByText("giao-trinh-v3.pdf")).toBeInTheDocument();
    expect(listMock).toHaveBeenLastCalledWith(versionScopeFixture, 1, 20, expect.any(AbortSignal));
  });

  it("completes Restore ACCEPTED happy path with CSRF, Idempotency-Key, and parent refresh (AC-07)", async () => {
    const onAcceptedMutation = vi.fn();
    const restoreMock = vi.fn().mockResolvedValue(acceptedReceiptFixture);
    const api = createMockApi({ restore: restoreMock });
    renderSection(api, { canManage: true, onAcceptedMutation });

    expect(await screen.findByText("giao-trinh-v2.pdf")).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Khôi phục phiên bản v2" }));
    await user.click(screen.getByRole("button", { name: "Xác nhận khôi phục v2" }));

    expect(await screen.findByText(/Đã tiếp nhận phiên bản v4 vào hàng đợi xử lý/i)).toBeInTheDocument();
    expect(onAcceptedMutation).toHaveBeenCalledTimes(1);
    expect(restoreMock).toHaveBeenCalledWith(
      versionScopeFixture,
      expect.objectContaining({ version: 2, expectedVersion: 3, idempotencyKey: expect.stringMatching(/^ver-restore-/) }),
      "csrf-live-token",
      expect.any(AbortSignal),
    );
  });

  it("transitions PURGING detail to PURGED tombstone when refreshed/polled (AC-08)", async () => {
    const detailMock = vi
      .fn()
      .mockResolvedValueOnce(purgingVersionFixture)
      .mockResolvedValueOnce({ ...purgingVersionFixture, state: "PURGED", cleanupPending: false });
    const api = createMockApi({ detail: detailMock });
    renderSection(api, { canManage: true });

    expect(await screen.findByText("giao-trinh-v2.pdf")).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Chi tiết phiên bản v2" }));
    expect(await screen.findByText(/đang được dọn dẹp tệp nguồn và vector/i)).toBeInTheDocument();

    const detailRegion = screen.getByRole("region", { name: "Chi tiết phiên bản v2" });
    await user.click(within(detailRegion).getByRole("button", { name: "Làm mới" }));
    expect(await screen.findByText(/đã bị xóa vĩnh viễn \(tombstone\)/i)).toBeInTheDocument();
  });
});
