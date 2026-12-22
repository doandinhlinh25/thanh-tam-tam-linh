import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { NotificationBell } from "./NotificationBell";
import { NotificationsPage } from "../pages/NotificationsPage";
import { AuthSessionProvider } from "../../auth/model/AuthSessionProvider";
import type { AuthApi } from "../../auth/api/authApi.types";
import { notificationsApi } from "../api/notificationsApi";
import { NotificationError, type NotificationItem } from "../api/notificationsApi.types";
import { deriveUnreadBadge } from "../model/useNotificationsInbox";

const ID_1 = "a".repeat(64);
const ID_2 = "b".repeat(64);
const TENANT_ID = "1".repeat(24);
const COURSE_ID = "2".repeat(24);

function makeNotification(overrides: Partial<NotificationItem> = {}): NotificationItem {
  return {
    id: ID_1,
    type: "document.completed",
    message: "Tài liệu Giải tích đã sẵn sàng.",
    tenantId: TENANT_ID,
    courseId: COURSE_ID,
    resourceId: "doc-001",
    occurredAt: "2026-12-19T10:00:00.000Z",
    createdAt: "2026-12-19T10:00:01.000Z",
    read: false,
    readAt: null,
    ...overrides,
  };
}

function renderBell(props: { userId?: string; enabled?: boolean } = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <NotificationBell userId={props.userId ?? "user-1"} enabled={props.enabled ?? true} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("deriveUnreadBadge", () => {
  it("computes honest bounded badge labels without global count fabrication", () => {
    expect(deriveUnreadBadge({ items: [], nextCursor: null }).label).toBeNull();
    expect(deriveUnreadBadge({ items: [], nextCursor: "c1" }).label).toBe("•");
    expect(deriveUnreadBadge({ items: [makeNotification()], nextCursor: null }).label).toBe("1");
    expect(deriveUnreadBadge({ items: [makeNotification()], nextCursor: "c2" }).label).toBe("1+");
  });
});

describe("NotificationBell & NotificationsInboxPanel", () => {
  it("renders nothing and sends 0 requests when disabled (AC-01)", () => {
    const listSpy = vi.spyOn(notificationsApi, "list");
    const { container } = renderBell({ enabled: false });
    expect(container.firstChild).toBeNull();
    expect(listSpy).not.toHaveBeenCalled();
  });

  it("shows the deletion notification without linking to removed content", async () => {
    const user = userEvent.setup();
    const message = "Tài liệu đã được xóa";
    vi.spyOn(notificationsApi, "list").mockResolvedValue({
      items: [makeNotification({ type: "document.deleted", message })],
      nextCursor: null,
    });
    renderBell();
    await user.click(await screen.findByRole("button", { name: /Thông báo, 1 tin chưa đọc/i }));
    expect(await screen.findByText("Đã xóa tài liệu")).toBeInTheDocument();
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: message })).not.toBeInTheDocument();
  });

  it("opens accessible drawer, renders XSS message as plain text, supports Escape focus return (AC-08, AC-09)", async () => {
    const user = userEvent.setup();
    const xssMessage = '<img src=x onerror="alert(1)"> Lời mời tổ chức';
    vi.spyOn(notificationsApi, "list").mockResolvedValue({
      items: [makeNotification({ type: "tenant.invitation", courseId: null, message: xssMessage })],
      nextCursor: null,
    });

    renderBell();
    const bell = await screen.findByRole("button", { name: /Thông báo, 1 tin chưa đọc/i });
    expect(bell).toHaveAttribute("aria-expanded", "false");

    await user.click(bell);
    const dialog = await screen.findByRole("dialog", { name: "Thông báo" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(await screen.findByText(xssMessage)).toBeInTheDocument();
    expect(dialog.querySelector("img")).toBeNull();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(bell).toHaveFocus();
  });

  it("handles empty filtered page with non-null nextCursor and loads next page (AC-03)", async () => {
    const user = userEvent.setup();
    const listSpy = vi
      .spyOn(notificationsApi, "list")
      .mockResolvedValueOnce({ items: [], nextCursor: "cursor-page-2" }) // badge
      .mockResolvedValueOnce({ items: [], nextCursor: "cursor-page-2" }) // badge refetch on open
      .mockResolvedValueOnce({ items: [], nextCursor: "cursor-page-2" }) // list page 1
      .mockResolvedValueOnce({
        items: [makeNotification({ id: ID_2, message: "Trang 2 có thông báo" })],
        nextCursor: null,
      });

    renderBell();
    const bell = await screen.findByRole("button", { name: /có thể có tin chưa đọc/i });
    await user.click(bell);

    expect(await screen.findByText("Không có thông báo hiển thị ở trang này")).toBeInTheDocument();
    const loadMore = screen.getByRole("button", { name: "Tải thêm" });
    await user.click(loadMore);

    expect(await screen.findByText("Trang 2 có thông báo")).toBeInTheDocument();
    expect(listSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ cursor: "cursor-page-2" }),
    );
  });

  it("fetches detail via GET /{id}, toggles read via PATCH /{id}, and prunes 404 items (AC-04, AC-05, AC-07)", async () => {
    const user = userEvent.setup();
    const item = makeNotification();
    vi.spyOn(notificationsApi, "list").mockResolvedValue({
      items: [item],
      nextCursor: null,
    });
    const getSpy = vi.spyOn(notificationsApi, "get").mockResolvedValue(item);
    const setReadSpy = vi.spyOn(notificationsApi, "setRead").mockResolvedValue({
      ...item,
      read: true,
      readAt: "2026-12-19T10:10:00.000Z",
    });

    renderBell();
    await user.click(await screen.findByRole("button", { name: /Thông báo/i }));
    await screen.findByText(item.message);

    await user.click(screen.getByRole("button", { name: "Chi tiết" }));
    expect(getSpy).toHaveBeenCalledWith(ID_1, expect.any(AbortSignal));
    expect(await screen.findByText("doc-001")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Đánh dấu đã đọc" }));
    expect(setReadSpy).toHaveBeenCalledWith("user-1", ID_1, true);
    expect(await screen.findByRole("button", { name: "Đánh dấu chưa đọc" })).toBeInTheDocument();

    // Now simulate 404 RESOURCE_NOT_FOUND on next toggle -> prunes item cleanly
    setReadSpy.mockRejectedValueOnce(
      new NotificationError("Không tìm thấy thông báo", "api", 404, "RESOURCE_NOT_FOUND"),
    );
    await user.click(screen.getByRole("button", { name: "Đánh dấu chưa đọc" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/không còn khả dụng/i);
    await waitFor(() => expect(screen.queryByText(item.message)).not.toBeInTheDocument());
  });

  it("shows recoverable non-logout states for 403 FEATURE_DISABLED and 503 (AC-07)", async () => {
    const user = userEvent.setup();
    vi.spyOn(notificationsApi, "list").mockRejectedValue(
      new NotificationError("disabled", "api", 403, "FEATURE_DISABLED"),
    );

    renderBell();
    await user.click(screen.getByRole("button", { name: "Thông báo" }));
    expect(await screen.findByText(/chưa được bật trên hệ thống/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Thử lại" })).not.toBeInTheDocument();

    // Retryable 503
    vi.spyOn(notificationsApi, "list").mockRejectedValue(
      new NotificationError("down", "api", 503, "DEPENDENCY_UNAVAILABLE"),
    );
    await user.click(screen.getByRole("button", { name: "Làm mới thông báo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/tạm thời chưa sẵn sàng/i);
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeInTheDocument();
  });

  it("switches to unread tab, prevents duplicate in-flight PATCH, and surfaces 401 re-login link (AC-03, AC-05, AC-07)", async () => {
    const user = userEvent.setup();
    const item = makeNotification();
    const listSpy = vi.spyOn(notificationsApi, "list").mockResolvedValue({
      items: [item],
      nextCursor: null,
    });
    let resolvePatch!: (value: NotificationItem) => void;
    const setReadSpy = vi.spyOn(notificationsApi, "setRead").mockImplementation(
      () => new Promise<NotificationItem>((resolve) => { resolvePatch = resolve; }),
    );

    renderBell();
    await user.click(await screen.findByRole("button", { name: /Thông báo/i }));
    await screen.findByText(item.message);

    // Switch to "Chưa đọc" tab
    await user.click(screen.getByRole("tab", { name: "Chưa đọc" }));
    await waitFor(() =>
      expect(listSpy).toHaveBeenCalledWith(expect.objectContaining({ unreadOnly: true })),
    );

    // Duplicate-submit guard while PATCH is in flight
    const toggleBtn = screen.getByRole("button", { name: "Đánh dấu đã đọc" });
    await user.click(toggleBtn);
    expect(toggleBtn).toBeDisabled();
    await user.click(toggleBtn);
    expect(setReadSpy).toHaveBeenCalledTimes(1);
    resolvePatch({ ...item, read: true, readAt: "2026-12-19T10:12:00.000Z" });
    await waitFor(() => expect(screen.queryByText(item.message)).not.toBeInTheDocument());

    // 401 SESSION_INVALID renders re-login link
    listSpy.mockRejectedValueOnce(
      new NotificationError("expired", "api", 401, "SESSION_INVALID"),
    );
    await user.click(screen.getByRole("tab", { name: "Tất cả" }));
    expect(await screen.findByRole("link", { name: "Đăng nhập lại" })).toHaveAttribute("href", "/login");
  });

  it("clears stale detailById on manual refresh, exposes tabpanel ARIA, and traps Tab inside drawer (F-01, F-02, F-03)", async () => {
    const user = userEvent.setup();
    const initial = makeNotification({ read: false, message: "Trạng thái ban đầu" });
    const updatedFromServer = makeNotification({
      read: true,
      readAt: "2026-12-19T11:00:00.000Z",
      message: "Đã cập nhật từ server",
    });

    const listSpy = vi
      .spyOn(notificationsApi, "list")
      .mockResolvedValue({ items: [initial], nextCursor: null });
    vi.spyOn(notificationsApi, "get").mockResolvedValue(initial);

    renderBell();
    await user.click(await screen.findByRole("button", { name: /Thông báo/i }));
    const dialog = await screen.findByRole("dialog", { name: "Thông báo" });
    await screen.findByText("Trạng thái ban đầu");

    // Verify ARIA tabpanel linkage (F-03)
    const allTab = screen.getByRole("tab", { name: "Tất cả" });
    const panel = screen.getByRole("tabpanel");
    expect(allTab).toHaveAttribute("aria-controls", panel.id);
    expect(panel).toHaveAttribute("aria-labelledby", allTab.id);

    // Inspect detail (populates detailById), then refresh with updated server response (F-01)
    await user.click(screen.getByRole("button", { name: "Chi tiết" }));
    await screen.findByText("doc-001");
    listSpy.mockResolvedValue({ items: [updatedFromServer], nextCursor: null });
    await user.click(screen.getByRole("button", { name: "Làm mới thông báo" }));
    expect(await screen.findByText("Đã cập nhật từ server")).toBeInTheDocument();

    // Focus trap keeps Tab inside modal dialog (F-02)
    for (let i = 0; i < 12; i += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await user.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it("renders flag-off card and unauthenticated redirect on NotificationsPage (F-07)", async () => {
    const stubAuthApi: AuthApi = {
      register: vi.fn(),
      login: vi.fn(),
      completeMfaLogin: vi.fn(),
      getMe: vi.fn(),
      getCsrf: vi.fn(),
      logout: vi.fn(),
    };
    const qc1 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={qc1}>
        <MemoryRouter initialEntries={["/notifications"]}>
          <AuthSessionProvider api={stubAuthApi} enabled={false}>
            <Routes>
              <Route path="/notifications" element={<NotificationsPage enabled={false} />} />
            </Routes>
          </AuthSessionProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByText(/chưa được bật/i)).toBeInTheDocument();
    unmount();

    const qc2 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc2}>
        <MemoryRouter initialEntries={["/notifications"]}>
          <AuthSessionProvider api={stubAuthApi} enabled={false}>
            <Routes>
              <Route path="/notifications" element={<NotificationsPage enabled={true} />} />
              <Route path="/login" element={<p>Login Redirect Target</p>} />
            </Routes>
          </AuthSessionProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Login Redirect Target")).toBeInTheDocument();
  });
});
