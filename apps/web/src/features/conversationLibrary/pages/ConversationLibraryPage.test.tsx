import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { AuthSessionProvider } from "../../auth/model/AuthSessionProvider";
import { AccountPage } from "../../auth/pages/AccountPage";
import type { TenantSummary } from "../../workspace/api/workspaceApi.types";
import { WorkspaceError } from "../../workspace/api/workspaceRequest";
import { WorkspacePage } from "../../workspace/pages/WorkspacePage";
import { account } from "../../../test/authFixtures";
import { course, tenant } from "../../../test/workspaceFixtures";
import {
  conversationActive,
  conversationListPage,
  conversationPinned,
  sampleExportJson,
  sampleExportTxt,
} from "../../../test/conversationLibraryFixtures";
import type { ConversationLibraryApi } from "../api/conversationLibraryApi.types";
import ConversationLibraryPage from "./ConversationLibraryPage";

type SessionAuthApi = NonNullable<ComponentProps<typeof AuthSessionProvider>["api"]>;

function makeAuthApi(overrides: Partial<SessionAuthApi> = {}): SessionAuthApi {
  return {
    getMe: vi.fn().mockResolvedValue(account),
    getCsrf: vi.fn().mockResolvedValue("csrf-token-test"),
    login: vi.fn(),
    completeMfaLogin: vi.fn(),
    logout: vi.fn().mockResolvedValue(undefined),
    register: vi.fn(),
    ...overrides,
  };
}

function makeConversationApi(
  overrides: Partial<ConversationLibraryApi> = {},
): ConversationLibraryApi {
  return {
    list: vi.fn().mockResolvedValue(conversationListPage()),
    detail: vi.fn().mockResolvedValue(conversationPinned),
    patch: vi.fn().mockResolvedValue({ ...conversationPinned, revision: 4 }),
    exportConversation: vi.fn().mockResolvedValue({
      blob: new Blob([sampleExportJson], { type: "application/json" }),
      filename: "conversation-conv-pinned-01.json",
      format: "json",
      contentType: "application/json",
    }),
    getCooldownUntil: vi.fn().mockReturnValue(undefined),
    ...overrides,
  };
}

function renderPage(
  api: ConversationLibraryApi,
  options: {
    authApi?: SessionAuthApi;
    onDownload?: (blob: Blob, filename: string) => void;
    tenantOverride?: TenantSummary;
  } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const authApi = options.authApi ?? makeAuthApi();
  const onDownload = options.onDownload ?? vi.fn();

  return {
    onDownload,
    authApi,
    ...render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/workspace/conversations"]}>
          <AuthSessionProvider api={authApi} enabled>
            <ConversationLibraryPage
              userId={account.id}
              tenant={options.tenantOverride ?? { ...tenant, role: "student" }}
              api={api}
              coursesOverride={[course]}
              onDownload={onDownload}
            />
          </AuthSessionProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("ConversationLibraryPage", () => {
  it("AC-01: shows disabled state on /workspace/conversations when flag is off", () => {
    vi.stubEnv("VITE_REAL_AUTH_ENABLED", "true");
    vi.stubEnv("VITE_CONVERSATION_LIBRARY_ENABLED", "false");
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const authApi = makeAuthApi();

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/workspace/conversations"]}>
          <AuthSessionProvider api={authApi} enabled>
            <Routes>
              <Route path="/workspace/*" element={<WorkspacePage />} />
            </Routes>
          </AuthSessionProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByText("Thư viện hội thoại chưa được bật.")).toBeInTheDocument();
  });

  it("AC-02: renders list items with badges, fallbacks for null title/course, and submits search/filter queries", async () => {
    const user = userEvent.setup();
    const api = makeConversationApi();
    renderPage(api);

    expect(await screen.findByText(conversationPinned.title!)).toBeInTheDocument();
    expect(screen.getByText("Đã ghim")).toBeInTheDocument();
    expect(screen.getByText("Hội thoại chưa đặt tên")).toBeInTheDocument();
    expect(screen.getByText("Không gắn môn học")).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText(/Tìm theo tiêu đề/i), "chương 1");
    await user.click(screen.getByRole("button", { name: "Tìm kiếm" }));

    await waitFor(() => {
      expect(api.list).toHaveBeenCalledWith(
        tenant.id,
        expect.objectContaining({ q: "chương 1", archived: "active", limit: 20 }),
        expect.any(AbortSignal),
      );
    });

    await user.selectOptions(screen.getByLabelText("Trạng thái lưu trữ"), "archived");
    await waitFor(() => {
      expect(api.list).toHaveBeenCalledWith(
        tenant.id,
        expect.objectContaining({ q: "chương 1", archived: "archived" }),
        expect.any(AbortSignal),
      );
    });
  });

  it("AC-03: supports cursor-stack pagination including empty page with non-null nextCursor", async () => {
    const user = userEvent.setup();
    const api = makeConversationApi({
      list: vi.fn().mockImplementation((_tid, query) => {
        if (!query?.cursor) {
          return Promise.resolve(conversationListPage([], "cursor-page-2"));
        }
        return Promise.resolve(conversationListPage([conversationActive], null));
      }),
    });
    renderPage(api);

    expect(
      await screen.findByText(/Không có hội thoại khả dụng trên trang 1/i),
    ).toBeInTheDocument();

    await user.click(screen.getAllByRole("button", { name: "Trang tiếp" })[0]);
    expect(await screen.findByText(conversationActive.title!)).toBeInTheDocument();
    expect(screen.getByText("Trang 2")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Trang trước" }));
    expect(await screen.findByText("Trang 1")).toBeInTheDocument();
  });

  it("AC-04 & AC-05: opens detail, validates rename input, and saves renamed title with CSRF", async () => {
    const user = userEvent.setup();
    const renamed = { ...conversationPinned, title: "Ôn tập chương 1 (bản mới)", revision: 4 };
    const api = makeConversationApi({
      patch: vi.fn().mockResolvedValue(renamed),
    });
    renderPage(api);

    await screen.findByText(conversationPinned.title!);
    await user.click(
      screen.getByRole("button", { name: `Xem chi tiết hội thoại ${conversationPinned.title}` }),
    );

    expect(await screen.findByText(conversationPinned.conversationId)).toBeInTheDocument();

    const renameInput = screen.getByLabelText("Đổi tiêu đề hội thoại");
    await user.clear(renameInput);
    await user.click(screen.getByRole("button", { name: "Lưu tên mới" }));
    expect(screen.getByText("Tiêu đề hội thoại không được để trống.")).toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();

    await user.type(renameInput, "Ôn tập chương 1 (bản mới)");
    await user.click(screen.getByRole("button", { name: "Lưu tên mới" }));

    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith(
        tenant.id,
        conversationPinned.conversationId,
        { revision: 3, title: "Ôn tập chương 1 (bản mới)" },
        "csrf-token-test",
        expect.any(AbortSignal),
      );
    });
    expect(await screen.findByText("Đã cập nhật tiêu đề hội thoại.")).toBeInTheDocument();
  });

  it("AC-06: toggles pin/unpin and archive/restore with CSRF", async () => {
    const user = userEvent.setup();
    let current = { ...conversationPinned };
    const api = makeConversationApi({
      detail: vi.fn().mockImplementation(() => Promise.resolve(current)),
      patch: vi.fn().mockImplementation((_tid, _cid, input) => {
        current = {
          ...current,
          ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
          ...(input.archived !== undefined ? { archived: input.archived } : {}),
          revision: current.revision + 1,
        };
        return Promise.resolve(current);
      }),
    });
    renderPage(api);

    await screen.findByText(conversationPinned.title!);
    await user.click(
      screen.getByRole("button", { name: `Xem chi tiết hội thoại ${conversationPinned.title}` }),
    );
    await screen.findByText(conversationPinned.conversationId);

    await user.click(screen.getByRole("button", { name: "Bỏ ghim" }));
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith(
        tenant.id,
        conversationPinned.conversationId,
        { revision: 3, pinned: false },
        "csrf-token-test",
        expect.any(AbortSignal),
      );
    });
    expect(await screen.findByText("Đã bỏ ghim hội thoại.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Lưu trữ" }));
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith(
        tenant.id,
        conversationPinned.conversationId,
        { revision: 4, archived: true },
        "csrf-token-test",
        expect.any(AbortSignal),
      );
    });
    expect(await screen.findByText("Đã lưu trữ hội thoại.")).toBeInTheDocument();
  });

  it("AC-07: handles 409 CONFLICT by alerting and refreshing detail/list", async () => {
    const user = userEvent.setup();
    const detailMock = vi
      .fn()
      .mockResolvedValueOnce(conversationPinned)
      .mockResolvedValue({ ...conversationPinned, revision: 5 });
    const api = makeConversationApi({
      detail: detailMock,
      patch: vi.fn().mockRejectedValue(new WorkspaceError("api", 409, "CONFLICT")),
    });
    renderPage(api);

    await screen.findByText(conversationPinned.title!);
    await user.click(
      screen.getByRole("button", { name: `Xem chi tiết hội thoại ${conversationPinned.title}` }),
    );
    await screen.findByText(conversationPinned.conversationId);

    await user.click(screen.getByRole("button", { name: "Bỏ ghim" }));
    expect(
      await screen.findByText(/Hội thoại vừa được cập nhật ở nơi khác/i),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(detailMock.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
  });

  it("AC-08: exports JSON/TXT blobs and surfaces 413 EXPORT_TOO_LARGE without downloading", async () => {
    const user = userEvent.setup();
    const onDownload = vi.fn();
    const api = makeConversationApi({
      exportConversation: vi
        .fn()
        .mockResolvedValueOnce({
          blob: new Blob([sampleExportTxt], { type: "text/plain; charset=utf-8" }),
          filename: "conversation-conv-pinned-01.txt",
          format: "txt",
          contentType: "text/plain; charset=utf-8",
        })
        .mockRejectedValueOnce(new WorkspaceError("api", 413, "EXPORT_TOO_LARGE")),
    });
    renderPage(api, { onDownload });

    await screen.findByText(conversationPinned.title!);
    await user.click(
      screen.getByRole("button", { name: `Xem chi tiết hội thoại ${conversationPinned.title}` }),
    );
    await screen.findByText(conversationPinned.conversationId);

    await user.click(screen.getByRole("button", { name: "Xuất TXT" }));
    await waitFor(() => {
      expect(onDownload).toHaveBeenCalledWith(
        expect.any(Blob),
        "conversation-conv-pinned-01.txt",
      );
    });
    expect(await screen.findByText(/Đã xuất hội thoại/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Xuất JSON" }));
    expect(
      await screen.findByText(/Hội thoại vượt quá giới hạn xuất tối đa/i),
    ).toBeInTheDocument();
    expect(onDownload).toHaveBeenCalledTimes(1);
  });

  it("AC-09: triggers session revalidation on 401 SESSION_INVALID", async () => {
    const getMe = vi
      .fn()
      .mockResolvedValueOnce(account)
      .mockResolvedValue(null);
    const authApi = makeAuthApi({ getMe });
    const api = makeConversationApi({
      list: vi.fn().mockRejectedValue(new WorkspaceError("api", 401, "SESSION_INVALID")),
    });
    renderPage(api, { authApi });

    await waitFor(() => {
      expect(getMe.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
  });

  it("AC-04 & AC-07: focuses detail heading on open and preserves rename draft across 409 CONFLICT refresh", async () => {
    const user = userEvent.setup();
    const detailMock = vi
      .fn()
      .mockResolvedValueOnce(conversationPinned)
      .mockResolvedValue({ ...conversationPinned, revision: 6 });
    const api = makeConversationApi({
      detail: detailMock,
      patch: vi.fn().mockRejectedValue(new WorkspaceError("api", 409, "CONFLICT")),
    });
    renderPage(api);

    await screen.findByText(conversationPinned.title!);
    await user.click(
      screen.getByRole("button", { name: `Xem chi tiết hội thoại ${conversationPinned.title}` }),
    );
    const detailPanel = screen.getByRole("region", { name: "Chi tiết hội thoại" });
    const detailHeading = await within(detailPanel).findByRole("heading", {
      level: 3,
      name: conversationPinned.title!,
    });
    expect(document.activeElement).toBe(detailHeading);

    const renameInput = screen.getByLabelText("Đổi tiêu đề hội thoại");
    await user.clear(renameInput);
    await user.type(renameInput, "Bản nháp tiêu đề giữ lại");
    await user.click(screen.getByRole("button", { name: "Lưu tên mới" }));

    expect(
      await screen.findByText(/Hội thoại vừa được cập nhật ở nơi khác/i),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(detailMock.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
    expect((screen.getByLabelText("Đổi tiêu đề hội thoại") as HTMLInputElement).value).toBe(
      "Bản nháp tiêu đề giữ lại",
    );
  });

  it("AC-09: enforces 429 Retry-After countdown and disables detail actions while cooling down", async () => {
    const user = userEvent.setup();
    const retryAt = Date.now() + 20_000;
    let activeCooldown: number | undefined;
    const api = makeConversationApi({
      patch: vi.fn().mockImplementation(() => {
        activeCooldown = retryAt;
        return Promise.reject(new WorkspaceError("api", 429, "RATE_LIMITED", retryAt));
      }),
      getCooldownUntil: vi
        .fn()
        .mockImplementation((_tid, op) => (op.startsWith("patch:") ? activeCooldown : undefined)),
    });
    renderPage(api);

    await screen.findByText(conversationPinned.title!);
    await user.click(
      screen.getByRole("button", { name: `Xem chi tiết hội thoại ${conversationPinned.title}` }),
    );
    await screen.findByText(conversationPinned.conversationId);

    await user.click(screen.getByRole("button", { name: "Bỏ ghim" }));
    expect(await screen.findByText(/Thử lại sau \d+s/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Lưu tên mới" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Bỏ ghim" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Lưu trữ" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Xuất JSON" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Xuất TXT" })).toBeDisabled();
  });

  it("AC-06: prevents double-submit while a PATCH mutation is in flight", async () => {
    const user = userEvent.setup();
    let resolvePatch!: (v: typeof conversationPinned) => void;
    const patchPromise = new Promise<typeof conversationPinned>((resolve) => {
      resolvePatch = resolve;
    });
    const api = makeConversationApi({
      patch: vi.fn().mockReturnValue(patchPromise),
    });
    renderPage(api);

    await screen.findByText(conversationPinned.title!);
    await user.click(
      screen.getByRole("button", { name: `Xem chi tiết hội thoại ${conversationPinned.title}` }),
    );
    await screen.findByText(conversationPinned.conversationId);

    const unpinBtn = screen.getByRole("button", { name: "Bỏ ghim" });
    await user.click(unpinBtn);
    await user.click(unpinBtn);
    expect(api.patch).toHaveBeenCalledTimes(1);

    resolvePatch({ ...conversationPinned, pinned: false, revision: 4 });
    expect(await screen.findByText("Đã bỏ ghim hội thoại.")).toBeInTheDocument();
  });

  it("AC-01: hides Lịch sử hội thoại link on AccountPage when flag is off", async () => {
    vi.stubEnv("VITE_REAL_AUTH_ENABLED", "true");
    vi.stubEnv("VITE_CONVERSATION_LIBRARY_ENABLED", "false");
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const authApi = makeAuthApi();

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/account"]}>
          <AuthSessionProvider api={authApi} enabled>
            <Routes>
              <Route path="/account" element={<AccountPage />} />
            </Routes>
          </AuthSessionProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText(account.fullName)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Lịch sử hội thoại" })).not.toBeInTheDocument();
  });

  it("AC-03: resets cursor to page 1 when filter changes and supports Về trang đầu", async () => {
    const user = userEvent.setup();
    const api = makeConversationApi({
      list: vi.fn().mockImplementation((_tid, query) => {
        if (!query?.cursor) {
          return Promise.resolve(conversationListPage([conversationPinned], "cursor-2"));
        }
        return Promise.resolve(conversationListPage([conversationActive], null));
      }),
    });
    renderPage(api);

    await screen.findByText(conversationPinned.title!);
    await user.click(screen.getByRole("button", { name: "Trang tiếp" }));
    expect(await screen.findByText("Trang 2")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Về trang đầu" }));
    expect(await screen.findByText("Trang 1")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Trang tiếp" }));
    expect(await screen.findByText("Trang 2")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Ghim"), "true");
    expect(await screen.findByText("Trang 1")).toBeInTheDocument();
  });

  it("AC-08: aborts in-flight export and prevents stray download when switching conversation", async () => {
    const user = userEvent.setup();
    const onDownload = vi.fn();
    let capturedSignal: AbortSignal | undefined;
    let resolveExport!: (value: {
      blob: Blob;
      filename: string;
      format: "txt";
      contentType: string;
    }) => void;

    const api = makeConversationApi({
      detail: vi.fn().mockImplementation((_tid, cid) =>
        Promise.resolve(cid === conversationActive.conversationId ? conversationActive : conversationPinned),
      ),
      exportConversation: vi.fn().mockImplementation((_tid, _cid, _fmt, signal) => {
        capturedSignal = signal;
        return new Promise((resolve) => {
          resolveExport = resolve;
        });
      }),
    });
    renderPage(api, { onDownload });

    await screen.findByText(conversationPinned.title!);
    await user.click(
      screen.getByRole("button", { name: `Xem chi tiết hội thoại ${conversationPinned.title}` }),
    );
    await screen.findByText(conversationPinned.conversationId);

    await user.click(screen.getByRole("button", { name: "Xuất TXT" }));
    expect(capturedSignal?.aborted).toBe(false);

    // Switch to another conversation mid-export
    await user.click(
      screen.getByRole("button", { name: `Xem chi tiết hội thoại ${conversationActive.title}` }),
    );
    expect(capturedSignal?.aborted).toBe(true);

    resolveExport({
      blob: new Blob([sampleExportTxt], { type: "text/plain; charset=utf-8" }),
      filename: "conversation-conv-pinned-01.txt",
      format: "txt",
      contentType: "text/plain; charset=utf-8",
    });

    await screen.findByText(conversationActive.conversationId);
    expect(onDownload).not.toHaveBeenCalled();
    expect(screen.queryByText(/Đã xuất hội thoại/i)).not.toBeInTheDocument();
  });
});
