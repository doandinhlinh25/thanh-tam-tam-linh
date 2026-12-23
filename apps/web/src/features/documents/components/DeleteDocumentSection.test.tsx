import { StrictMode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { AuthSessionProvider } from "../../auth/model/AuthSessionProvider";
import { WorkspaceError } from "../../workspace/api/workspaceRequest";
import { account } from "../../../test/authFixtures";
import { courseId, tenantId } from "../../../test/workspaceFixtures";
import type { CourseDeletion, CourseDeletionApi } from "../api/courseDeletionApi";
import { DeleteDocumentSection } from "./DeleteDocumentSection";

type SessionAuthApi = NonNullable<ComponentProps<typeof AuthSessionProvider>["api"]>;
const authApi = (): SessionAuthApi => ({
  getMe: vi.fn().mockResolvedValue(account), getCsrf: vi.fn().mockResolvedValue("csrf-token-test"),
  login: vi.fn(), completeMfaLogin: vi.fn(), logout: vi.fn().mockResolvedValue(undefined), register: vi.fn(),
});
const reference = { id: "doc-1", courseId };
const state = (status: CourseDeletion["status"], cleanupStatus: CourseDeletion["cleanupStatus"]): CourseDeletion =>
  ({ documentId: "doc-1", deletionId: `del-${"b".repeat(64)}`, status, cleanupStatus, deletedAt: "2026-12-22T05:00:00Z" });

async function show(api: CourseDeletionApi, onDeleted = vi.fn()) {
  const auth = authApi();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthSessionProvider api={auth} enabled>
        <StrictMode><DeleteDocumentSection scope={{ userId: account.id, tenantId, courseId }} reference={reference} fileName="Chuong-1.pdf" onDeleted={onDeleted} api={api} pollMs={20} /></StrictMode>
      </AuthSessionProvider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(auth.getCsrf).toHaveBeenCalled());
  return { user: userEvent.setup(), onDeleted };
}

describe("DeleteDocumentSection", () => {
  it("asks for confirmation, then follows cleanup until it is done", async () => {
    const api: CourseDeletionApi = {
      remove: vi.fn().mockResolvedValue(state("DELETING", "PENDING")),
      progress: vi.fn().mockResolvedValueOnce(state("DELETING", "PENDING")).mockResolvedValue(state("DELETED", "DONE")),
    };
    const { user, onDeleted } = await show(api);
    await user.click(screen.getByRole("button", { name: "Xóa tài liệu" }));
    expect(screen.getByRole("group", { name: "Xác nhận xóa tài liệu" })).toHaveTextContent("Chuong-1.pdf");
    expect(api.remove).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Xác nhận xóa" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Đã xóa khỏi môn học");
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    expect(api.remove).toHaveBeenCalledWith(tenantId, courseId, "doc-1", "csrf-token-test");
    expect(api.progress).toHaveBeenCalledWith(tenantId, courseId, "doc-1", "csrf-token-test");
  });

  it("closes at once when the progress read is refused", async () => {
    const api: CourseDeletionApi = { remove: vi.fn().mockResolvedValue(state("DELETING", "PENDING")), progress: vi.fn().mockRejectedValue(new WorkspaceError("api", 403, "ACCESS_DENIED")) };
    const { user, onDeleted } = await show(api);
    await user.click(screen.getByRole("button", { name: "Xóa tài liệu" }));
    await user.click(screen.getByRole("button", { name: "Xác nhận xóa" }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    expect(api.progress).toHaveBeenCalledTimes(1);
  });

  it("stops asking after repeated progress failures and can still be closed", async () => {
    const api: CourseDeletionApi = { remove: vi.fn().mockResolvedValue(state("DELETING", "PENDING")), progress: vi.fn().mockRejectedValue(new Error("down")) };
    const { user, onDeleted } = await show(api);
    await user.click(screen.getByRole("button", { name: "Xóa tài liệu" }));
    await user.click(screen.getByRole("button", { name: "Xác nhận xóa" }));
    await screen.findByText(/sẽ được dọn trong nền/);
    expect(api.progress).toHaveBeenCalledTimes(3);
    expect(onDeleted).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Đóng" }));
    expect(onDeleted).toHaveBeenCalledTimes(1);
  });

  it("can be cancelled without sending anything", async () => {
    const api: CourseDeletionApi = { remove: vi.fn(), progress: vi.fn() };
    const { user } = await show(api);
    await user.click(screen.getByRole("button", { name: "Xóa tài liệu" }));
    await user.click(screen.getByRole("button", { name: "Hủy" }));
    expect(screen.getByRole("button", { name: "Xóa tài liệu" })).toBeInTheDocument();
    expect(api.remove).not.toHaveBeenCalled();
  });

  it("explains a refusal and lets the user try again", async () => {
    const api: CourseDeletionApi = { remove: vi.fn().mockRejectedValue(new WorkspaceError("api", 403, "ACCESS_DENIED")), progress: vi.fn() };
    const { user, onDeleted } = await show(api);
    await user.click(screen.getByRole("button", { name: "Xóa tài liệu" }));
    await user.click(screen.getByRole("button", { name: "Xác nhận xóa" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("không có quyền xóa");
    expect(screen.getByRole("button", { name: "Xác nhận xóa" })).toBeEnabled();
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it("treats Document's not-found as already deleted", async () => {
    const api: CourseDeletionApi = { remove: vi.fn().mockRejectedValue(new WorkspaceError("api", 404, "RESOURCE_NOT_FOUND")), progress: vi.fn() };
    const { user, onDeleted } = await show(api);
    await user.click(screen.getByRole("button", { name: "Xóa tài liệu" }));
    await user.click(screen.getByRole("button", { name: "Xác nhận xóa" }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
  });

  it("does not report success for a 404 that is not Document's", async () => {
    const api: CourseDeletionApi = { remove: vi.fn().mockRejectedValue(new WorkspaceError("http", 404)), progress: vi.fn() };
    const { user, onDeleted } = await show(api);
    await user.click(screen.getByRole("button", { name: "Xóa tài liệu" }));
    await user.click(screen.getByRole("button", { name: "Xác nhận xóa" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Không xóa được");
    expect(onDeleted).not.toHaveBeenCalled();
  });
});
