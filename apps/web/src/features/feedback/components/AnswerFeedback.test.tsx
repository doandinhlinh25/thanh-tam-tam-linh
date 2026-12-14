import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AuthSessionProvider } from "../../auth/model/AuthSessionProvider";
import { renderApp } from "../../../test/renderApp";
import { account } from "../../../test/authFixtures";
import { courseId, failure, shared, tenantId } from "../../../test/workspaceFixtures";
import { history, saved, turn } from "../../../test/feedbackFixtures";
import { createFeedbackApi } from "../api/feedbackApi";
import { AnswerFeedback } from "./AnswerFeedback";
const scope = { userId: account.id, tenantId, courseId };
const thread = { id: turn.conversationId, courseId, source: "course_only", title: "Test" } as const;
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const write = vi.fn<() => Promise<Response>>();
let reads: number;
const bodies: unknown[] = [];
beforeEach(() => {
  reads = 0; bodies.length = 0; write.mockReset().mockImplementation(async () => response(shared(saved)));
  for (const key of ["VITE_DOCUMENT_READS_ENABLED", "VITE_REAL_AUTH_ENABLED", "VITE_FEEDBACK_REVIEW_ENABLED"]) vi.stubEnv(key, "true");
  vi.stubEnv("VITE_FEEDBACK_SAMPLE_TURNS", JSON.stringify([turn]));
  vi.stubGlobal("fetch", vi.fn(async (url: URL, init: RequestInit) => {
    if (url.pathname.endsWith("/me")) { reads++; return response({ code: "success", account }); }
    if (url.pathname.endsWith("/csrf")) return response({ code: "success", csrfToken: "csrf" });
    if (url.pathname.endsWith("/feedback")) { bodies.push(JSON.parse(String(init.body))); return write(); }
    throw new Error("Unexpected request");
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
async function open() {
  const api = createFeedbackApi({ fetcher: async () => response(shared(history)) });
  const { items: [question, message] } = await api.messages(scope, thread, "");
  const view = renderApp(<AuthSessionProvider><AnswerFeedback scope={scope} thread={thread} message={message} question={question} /></AuthSessionProvider>, "/workspace/feedback");
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  return view;
}
it("explains withdrawal before saving and links the explanation to the action", async () => {
  await open();
  expect(screen.getByRole("button", { name: "Lưu riêng tư và rút chia sẻ nếu có" }))
    .toHaveAccessibleDescription(/lần tải tiếp theo.*không thu hồi nội dung.*đã đọc/i);
  expect(bodies).toEqual([]);
});
it("requires a rating, keeps the draft on rejection and sends only an explicit edit", async () => {
  await open();
  const privateAction = "Lưu riêng tư và rút chia sẻ nếu có";
  click(privateAction);
  fireEvent.click(screen.getByLabelText("Tích cực"));
  const field = screen.getByRole("textbox");
  fireEvent.change(field, { target: { value: "a".repeat(2001) } }); click(privateAction);
  expect(field).toHaveAttribute("aria-invalid", "true");
  fireEvent.change(field, { target: { value: "🌱".repeat(2000) } });
  expect(field).toHaveAttribute("aria-invalid", "false");
  fireEvent.change(field, { target: { value: "Giữ lại" } }); click("Chỉ lưu đánh giá");
  expect(bodies).toEqual([]);
  write.mockRejectedValueOnce(new Error("lost")); click(privateAction);
  expect(await screen.findByRole("alert")).toHaveTextContent("Chưa xác nhận");
  expect(field).toHaveValue("Giữ lại");
  expect(bodies).toEqual([{ rating: "positive", shareForReview: false, comment: "Giữ lại" }]);
  click("hủy thay đổi"); fireEvent.click(screen.getByLabelText("Xóa nhận xét đã lưu")); click(privateAction);
  await screen.findByText(/Đã lưu riêng tư/);
  expect(bodies[1]).toEqual({ rating: "positive", shareForReview: false, comment: "" });
});
it("requires confirmation and never falls back to private on rejection", async () => {
  await open(); fireEvent.click(screen.getByLabelText("Tích cực")); click("Xem lại và chia sẻ");
  expect(screen.getByRole("dialog")).toHaveTextContent(history.messages[0].content);
  click("Hủy"); expect(bodies).toHaveLength(0);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Ví dụ" } });
  click("Xem lại và chia sẻ"); write.mockResolvedValueOnce(response(failure("VALIDATION_ERROR"), 422)); click("Đồng ý chia sẻ");
  await screen.findByRole("alert");
  expect(bodies).toEqual([{ rating: "positive", comment: "Ví dụ", shareForReview: true }]);
  expect(screen.queryByRole("dialog")).toBeNull();
});
it("does not duplicate requests or revalidate a different page on a late 401", async () => {
  const view = await open(); fireEvent.click(screen.getByLabelText("Tích cực"));
  let finish!: (r: Response) => void;
  write.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  click("Chỉ lưu đánh giá"); click("Chỉ lưu đánh giá");
  expect(bodies).toEqual([{ rating: "positive" }]); view.unmount();
  await act(async () => finish(response(failure("SESSION_INVALID"), 401)));
  expect(reads).toBe(1);
});
it.each([403, 404, 503, 504])("reports HTTP %i without a second write or session refresh", async status => {
  await open();
  write.mockResolvedValueOnce(response(failure("DEPENDENCY_UNAVAILABLE"), status));
  fireEvent.click(screen.getByLabelText("Tích cực")); click("Chỉ lưu đánh giá");
  const alert = await screen.findByRole("alert");
  expect(alert).not.toHaveTextContent("Synthetic upstream");
  expect(alert).toHaveFocus();
  expect(write).toHaveBeenCalledTimes(1); expect(reads).toBe(1);
});
it("revalidates an expired session once without replaying the POST", async () => {
  await open();
  write.mockResolvedValueOnce(response(failure("SESSION_INVALID"), 401));
  fireEvent.click(screen.getByLabelText("Tích cực")); click("Chỉ lưu đánh giá");
  await waitFor(() => expect(reads).toBe(2));
  expect(write).toHaveBeenCalledTimes(1);
});
