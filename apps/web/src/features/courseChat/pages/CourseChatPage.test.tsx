import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { AuthSessionProvider } from "../../auth/model/AuthSessionProvider";
import { WorkspaceError } from "../../workspace/api/workspaceRequest";
import { workspaceApi } from "../../workspace/api/workspaceApi";
import { account } from "../../../test/authFixtures";
import { course, tenant } from "../../../test/workspaceFixtures";
import { conversationId } from "../../../test/courseChatFixtures";
import type { ChatAnswer, CourseChatApi } from "../api/courseChatApi.types";
import { chatStore } from "../model/chatStore";
import CourseChatPage from "./CourseChatPage";

type SessionAuthApi = NonNullable<ComponentProps<typeof AuthSessionProvider>["api"]>;

const authApi = (): SessionAuthApi => ({
  getMe: vi.fn().mockResolvedValue(account),
  getCsrf: vi.fn().mockResolvedValue("csrf-token-test"),
  login: vi.fn(),
  completeMfaLogin: vi.fn(),
  logout: vi.fn().mockResolvedValue(undefined),
  register: vi.fn(),
});

const answer: ChatAnswer = {
  conversationId,
  messageId: "msg-a1",
  status: "answered",
  answer: "Chương 1 giới thiệu khoa học máy tính. [1]",
  citations: [{ citationId: "c1", documentId: "d1", documentName: "CS101-Chuong-1.pdf", pageFrom: 2, pageTo: 3, snippet: "Đoạn trích chương 1.", sourceType: "official" }],
  latencyMs: 900,
};

function makeApi(overrides: Partial<CourseChatApi> = {}): CourseChatApi {
  return {
    ask: vi.fn().mockResolvedValue(answer),
    conversations: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    conversation: vi.fn(),
    deleteConversation: vi.fn().mockResolvedValue(undefined),
    sendFeedback: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

async function renderPage(api: CourseChatApi) {
  const auth = authApi();
  const view = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <MemoryRouter initialEntries={["/workspace/assistant"]}>
        <AuthSessionProvider api={auth} enabled>
          <CourseChatPage userId={account.id} tenant={{ ...tenant, role: "student" }} api={api} coursesOverride={[course]} />
        </AuthSessionProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(auth.getCsrf).toHaveBeenCalled());
  return { user: userEvent.setup(), unmount: view.unmount };
}

beforeEach(() => {
  chatStore.clear({ forget: true });
  // The sources bar is covered by its own test; hide it here.
  vi.spyOn(workspaceApi, "documents").mockRejectedValue(new WorkspaceError("http", 503));
});

describe("CourseChatPage", () => {
  it("asks a question in the only course and shows the answer with its sources", async () => {
    const api = makeApi();
    const { user } = await renderPage(api);
    await user.type(screen.getByLabelText("Câu hỏi"), "Chương 1 nói gì?{Enter}");

    const reply = await screen.findByRole("article", { name: "Câu trả lời của trợ lý" });
    expect(reply).toHaveTextContent("Chương 1 giới thiệu khoa học máy tính.");
    expect(within(reply).getByText("CS101-Chuong-1.pdf")).toBeInTheDocument();
    expect(within(reply).getByText("trang 2–3")).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Câu hỏi của bạn" })).toHaveTextContent("Chương 1 nói gì?");
    expect(screen.getByLabelText("Câu hỏi")).toHaveValue("");
    expect(api.ask).toHaveBeenCalledWith(expect.objectContaining({ courseId: course.id, tenantId: tenant.id, question: "Chương 1 nói gì?", csrfToken: "csrf-token-test" }), expect.anything());
  });

  it("continues the same conversation on the next question", async () => {
    const api = makeApi();
    const { user } = await renderPage(api);
    await user.type(screen.getByLabelText("Câu hỏi"), "Câu một{Enter}");
    await screen.findByRole("article", { name: "Câu trả lời của trợ lý" });
    await user.type(screen.getByLabelText("Câu hỏi"), "Câu hai{Enter}");
    await waitFor(() => expect(api.ask).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.ask).mock.calls[0][0].conversationId).toBeUndefined();
    expect(vi.mocked(api.ask).mock.calls[1][0].conversationId).toBe(conversationId);
  });

  it("marks an insufficient-evidence refusal without sources", async () => {
    const api = makeApi({ ask: vi.fn().mockResolvedValue({ ...answer, status: "insufficient_evidence", answer: "Chưa đủ thông tin.", citations: [] }) });
    const { user } = await renderPage(api);
    await user.type(screen.getByLabelText("Câu hỏi"), "Thời tiết hôm nay?{Enter}");
    const reply = await screen.findByRole("article", { name: "Trợ lý chưa đủ thông tin" });
    expect(within(reply).queryByRole("region", { name: "Nguồn trích dẫn" })).toBeNull();
  });

  it("shows small talk as a plain reply, not as a refusal", async () => {
    const api = makeApi({ ask: vi.fn().mockResolvedValue({ ...answer, status: "conversational", answer: "Chào bạn!", citations: [] }) });
    const { user } = await renderPage(api);
    await user.type(screen.getByLabelText("Câu hỏi"), "hello{Enter}");
    const reply = await screen.findByRole("article", { name: "Câu trả lời của trợ lý" });
    expect(reply).toHaveTextContent("Chào bạn!");
    expect(within(reply).queryByRole("region", { name: "Nguồn trích dẫn" })).toBeNull();
    expect(screen.queryByText("Chưa đủ thông tin trong tài liệu môn học")).toBeNull();
  });

  it("keeps the draft after a failure and resends with the same idempotency key", async () => {
    const ask = vi.fn()
      .mockRejectedValueOnce(new WorkspaceError("http", 504))
      .mockResolvedValueOnce(answer);
    const api = makeApi({ ask });
    const { user } = await renderPage(api);
    await user.type(screen.getByLabelText("Câu hỏi"), "Chương 1 nói gì?{Enter}");

    expect(await screen.findByRole("alert")).toHaveTextContent("phản hồi quá lâu");
    expect(screen.getByLabelText("Câu hỏi")).toHaveValue("Chương 1 nói gì?");
    expect(screen.queryByRole("article", { name: "Câu hỏi của bạn" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Gửi lại" }));
    await screen.findByRole("article", { name: "Câu trả lời của trợ lý" });
    expect(ask.mock.calls[1][0].idempotencyKey).toBe(ask.mock.calls[0][0].idempotencyKey);
  });

  it("waits for Retry-After before allowing another question", async () => {
    const api = makeApi({ ask: vi.fn().mockRejectedValue(new WorkspaceError("api", 429, "CHAT_USER_QUOTA_EXCEEDED", Date.now() + 60_000)) });
    const { user } = await renderPage(api);
    await user.type(screen.getByLabelText("Câu hỏi"), "Câu hỏi{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("hết lượt hỏi");
    expect(screen.getByRole("button", { name: /Gửi lại sau 1 phút/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Gửi" })).toBeDisabled();
  });

  it("blocks empty and over-long questions", async () => {
    const api = makeApi();
    const { user } = await renderPage(api);
    expect(screen.getByRole("button", { name: "Gửi" })).toBeDisabled();
    await user.click(screen.getByLabelText("Câu hỏi"));
    await user.paste("a".repeat(4001));
    expect(screen.getByText("4001/4000")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Gửi" })).toBeDisabled();
    expect(api.ask).not.toHaveBeenCalled();
  });

  it("opens a past conversation from the history list", async () => {
    const api = makeApi({
      conversations: vi.fn().mockResolvedValue({ items: [{ conversationId, courseId: course.id, title: "Giới thiệu", createdAt: "2026-12-22T03:00:00Z", updatedAt: "2026-12-22T03:05:00Z", lastMessageAt: "2026-12-22T03:05:00Z" }], nextCursor: null }),
      conversation: vi.fn().mockResolvedValue({
        conversationId, courseId: course.id, title: "Giới thiệu", nextCursor: null,
        messages: [
          { messageId: "u1", role: "user", content: "Câu cũ", status: null, citations: [], createdAt: "2026-12-22T03:00:00Z" },
          { messageId: "a1", role: "assistant", content: "Trả lời cũ", status: "answered", citations: answer.citations, createdAt: "2026-12-22T03:00:30Z" },
        ],
      }),
    });
    const { user } = await renderPage(api);
    await user.click(await screen.findByRole("button", { name: /^Giới thiệu/ }));
    expect(await screen.findByText("Trả lời cũ")).toBeInTheDocument();
    expect(api.conversation).toHaveBeenCalledWith(tenant.id, conversationId, expect.anything());
  });

  it("keeps the thread and the draft when the page is remounted", async () => {
    const api = makeApi();
    const first = await renderPage(api);
    await first.user.type(screen.getByLabelText("Câu hỏi"), "Câu một{Enter}");
    await screen.findByRole("article", { name: "Câu trả lời của trợ lý" });
    await first.user.type(screen.getByLabelText("Câu hỏi"), "đang gõ dở");
    first.unmount();

    await renderPage(api);
    expect(screen.getByRole("article", { name: "Câu trả lời của trợ lý" })).toBeInTheDocument();
    expect(screen.getByLabelText("Câu hỏi")).toHaveValue("đang gõ dở");
  });

  it("shows an answer that arrives after the page was remounted", async () => {
    let resolve!: (value: ChatAnswer) => void;
    const ask = vi.fn<CourseChatApi["ask"]>(() => new Promise<ChatAnswer>(done => { resolve = done; }));
    const api = makeApi({ ask });
    const first = await renderPage(api);
    await first.user.type(screen.getByLabelText("Câu hỏi"), "Câu chậm{Enter}");
    await waitFor(() => expect(ask).toHaveBeenCalled());
    first.unmount();

    await renderPage(api);
    expect(screen.getByRole("status")).toHaveTextContent("soạn câu trả lời");
    expect(ask.mock.calls[0][1]?.aborted).toBe(false);
    resolve(answer);
    expect(await screen.findByRole("article", { name: "Câu trả lời của trợ lý" })).toBeInTheDocument();
  });

  it("reopens the saved conversation after a reload, storing only IDs", async () => {
    const conversation = vi.fn().mockResolvedValue({
      conversationId, courseId: course.id, title: "Giới thiệu", nextCursor: null,
      messages: [{ messageId: "a1", role: "assistant", content: "Trả lời cũ", status: "answered", citations: answer.citations, createdAt: "2026-12-22T03:00:30Z" }],
    });
    const api = makeApi({ conversation });
    const first = await renderPage(api);
    await first.user.type(screen.getByLabelText("Câu hỏi"), "Câu bí mật{Enter}");
    await screen.findByRole("article", { name: "Câu trả lời của trợ lý" });
    const saved = JSON.stringify({ ...window.localStorage });
    expect(saved).toContain(conversationId);
    expect(saved).not.toContain("Câu bí mật");
    first.unmount();

    chatStore.clear(); // A reload loses memory but not storage.
    await renderPage(api);
    expect(await screen.findByText("Trả lời cũ")).toBeInTheDocument();
    expect(conversation).toHaveBeenCalledWith(tenant.id, conversationId, expect.anything());
  });

  it("forgets everything on sign-out", async () => {
    const first = await renderPage(makeApi());
    await first.user.type(screen.getByLabelText("Câu hỏi"), "Câu một{Enter}");
    await screen.findByRole("article", { name: "Câu trả lời của trợ lý" });
    first.unmount();
    chatStore.clear({ forget: true });
    expect(window.localStorage.length).toBe(0);
  });

  const past = { conversationId, courseId: course.id, title: "Giới thiệu", createdAt: "2026-12-22T03:00:00Z", updatedAt: "2026-12-22T03:05:00Z", lastMessageAt: null };

  it("deletes a past conversation only after confirmation", async () => {
    let deleted = false;
    const api = makeApi({
      conversations: vi.fn(async () => ({ items: deleted ? [] : [past], nextCursor: null })),
      deleteConversation: vi.fn(async () => { deleted = true; }),
    });
    const { user } = await renderPage(api);
    await user.click(await screen.findByRole("button", { name: "Xóa cuộc trò chuyện: Giới thiệu" }));
    await user.click(screen.getByRole("button", { name: "Hủy" }));
    expect(api.deleteConversation).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Xóa cuộc trò chuyện: Giới thiệu" }));
    await user.click(screen.getByRole("button", { name: "Xóa" }));
    expect(await screen.findByText("Chưa có cuộc trò chuyện nào trong môn này.")).toBeInTheDocument();
    expect(api.deleteConversation).toHaveBeenCalledWith(tenant.id, conversationId, "csrf-token-test");
  });

  it("keeps the dialog open with a message when deleting fails", async () => {
    const api = makeApi({
      conversations: vi.fn().mockResolvedValue({ items: [past], nextCursor: null }),
      deleteConversation: vi.fn().mockRejectedValue(new WorkspaceError("http", 503)),
    });
    const { user } = await renderPage(api);
    await user.click(await screen.findByRole("button", { name: "Xóa cuộc trò chuyện: Giới thiệu" }));
    await user.click(screen.getByRole("button", { name: "Xóa" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Không xóa được cuộc trò chuyện");
    expect(screen.getByRole("button", { name: "Xóa cuộc trò chuyện: Giới thiệu" })).toBeInTheDocument();
  });

  it("rates an answer and can then report its sources as wrong", async () => {
    const api = makeApi();
    const { user } = await renderPage(api);
    await user.type(screen.getByLabelText("Câu hỏi"), "Câu một{Enter}");
    await screen.findByRole("article", { name: "Câu trả lời của trợ lý" });
    expect(screen.queryByRole("button", { name: "Nguồn trích dẫn sai" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Chưa tốt" }));
    await user.click(await screen.findByRole("button", { name: "Nguồn trích dẫn sai" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Nguồn trích dẫn sai" })).toHaveAttribute("aria-pressed", "true"));
    expect(api.sendFeedback).toHaveBeenLastCalledWith(tenant.id, "msg-a1", { rating: "negative", wrongSource: true }, "csrf-token-test");
  });

  it("does not mark a rating that failed to send", async () => {
    const api = makeApi({ sendFeedback: vi.fn().mockRejectedValue(new WorkspaceError("http", 503)) });
    const { user } = await renderPage(api);
    await user.type(screen.getByLabelText("Câu hỏi"), "Câu một{Enter}");
    await screen.findByRole("article", { name: "Câu trả lời của trợ lý" });
    await user.click(screen.getByRole("button", { name: "Hữu ích" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Chưa gửi được đánh giá");
    expect(screen.getByRole("button", { name: "Hữu ích" })).toHaveAttribute("aria-pressed", "false");
  });
});
