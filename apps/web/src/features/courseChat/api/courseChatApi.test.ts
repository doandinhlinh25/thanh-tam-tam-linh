import { describe, expect, it, vi } from "vitest";
import { WorkspaceError } from "../../workspace/api/workspaceRequest";
import { courseId, failure, shared, tenantId } from "../../../test/workspaceFixtures";
import { answered, citation, conversational, conversationId, detail, idempotencyKey, refused, summary } from "../../../test/courseChatFixtures";
import { createCourseChatApi } from "./courseChatApi";

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

const ask = { tenantId, courseId, question: "  Chương 1 nói gì?  ", idempotencyKey, csrfToken: "csrf-1" };

function setup(response: Response) {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);
  return { fetcher, api: createCourseChatApi({ fetcher, baseUrl: "" }) };
}

describe("courseChatApi.ask", () => {
  it("posts a trimmed course_only question with tenant, CSRF and idempotency headers", async () => {
    const { fetcher, api } = setup(json(shared(answered)));
    const result = await api.ask({ ...ask, conversationId });
    expect(result).toMatchObject({ status: "answered", conversationId, messageId: "msg-a1", latencyMs: 1200 });
    expect(result.citations[0]).toMatchObject({ documentName: citation.document_name, pageFrom: 2, pageTo: 3 });
    const [url, init] = fetcher.mock.calls[0];
    expect(new URL(String(url)).pathname).toBe(`/api/v1/courses/${courseId}/chat`);
    expect(init?.method).toBe("POST");
    const headers = init?.headers as Record<string, string>;
    expect(headers["X-Tenant-Id"]).toBe(tenantId);
    expect(headers["X-CSRF-Token"]).toBe("csrf-1");
    expect(headers["Idempotency-Key"]).toBe(idempotencyKey);
    expect(JSON.parse(String(init?.body))).toEqual({ question: "Chương 1 nói gì?", conversation_id: conversationId });
  });

  it("omits conversation_id for a new conversation", async () => {
    const { fetcher, api } = setup(json(shared(answered)));
    await api.ask(ask);
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({ question: "Chương 1 nói gì?" });
  });

  it("decodes an insufficient-evidence refusal without citations", async () => {
    const { api } = setup(json(shared(refused)));
    await expect(api.ask(ask)).resolves.toMatchObject({ status: "insufficient_evidence", citations: [] });
  });

  it("decodes small talk without citations and rejects it with citations", async () => {
    await expect(setup(json(shared(conversational))).api.ask(ask)).resolves.toMatchObject({ status: "conversational", answer: conversational.answer, citations: [] });
    await expect(setup(json(shared({ ...conversational, citations: [citation] }))).api.ask(ask)).rejects.toMatchObject({ kind: "invalid-response" });
  });

  it("opens a conversation that contains small talk", async () => {
    const message = { message_id: "msg-a3", role: "assistant", content: conversational.answer, status: "conversational", citations: [], created_at: "2026-12-22T03:01:00Z" };
    const { api } = setup(json(shared({ ...detail, messages: [...detail.messages, message] })));
    const result = await api.conversation(tenantId, conversationId);
    expect(result.messages.at(-1)).toMatchObject({ status: "conversational", citations: [] });
  });

  it("restores the caller's stored rating and ignores it on user messages", async () => {
    const mine = { rating: "negative", reason: "wrong_source" };
    const messages = detail.messages.map(m => ({ ...m, my_feedback: m.role === "assistant" ? mine : null }));
    const { api } = setup(json(shared({ ...detail, messages })));
    const opened = await api.conversation(tenantId, conversationId);
    expect(opened.messages.map(m => m.feedback)).toEqual(opened.messages.map(m => m.role === "assistant" ? { rating: "negative", wrongSource: true } : undefined));
    const bad = setup(json(shared({ ...detail, messages: messages.map(m => m.role === "assistant" ? { ...m, my_feedback: { rating: "meh", reason: null } } : m) })));
    await expect(bad.api.conversation(tenantId, conversationId)).rejects.toMatchObject({ kind: "invalid-response" });
  });

  it("rejects an answer without citations and a refusal with citations", async () => {
    await expect(setup(json(shared({ ...answered, citations: [] }))).api.ask(ask)).rejects.toMatchObject({ kind: "invalid-response" });
    await expect(setup(json(shared({ ...refused, citations: [citation] }))).api.ask(ask)).rejects.toMatchObject({ kind: "invalid-response" });
  });

  it("rejects citations whose page range is reversed", async () => {
    const { api } = setup(json(shared({ ...answered, citations: [{ ...citation, page_from: 4, page_to: 2 }] })));
    await expect(api.ask(ask)).rejects.toMatchObject({ kind: "invalid-response" });
  });

  it("validates input before any request", async () => {
    const { fetcher, api } = setup(json(shared(answered)));
    await expect(api.ask({ ...ask, question: "   " })).rejects.toMatchObject({ status: 400 });
    await expect(api.ask({ ...ask, question: "a".repeat(4001) })).rejects.toMatchObject({ status: 400 });
    await expect(api.ask({ ...ask, courseId: "not-a-course" })).rejects.toMatchObject({ status: 400 });
    await expect(api.ask({ ...ask, idempotencyKey: "123" })).rejects.toBeInstanceOf(WorkspaceError);
    await expect(api.ask({ ...ask, csrfToken: " " })).rejects.toMatchObject({ errorCode: "CSRF_INVALID" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("keeps the Chat error code and Retry-After for a rate limit", async () => {
    const { api } = setup(json(failure("RATE_LIMITED"), 429, { "Retry-After": "30" }));
    const error = (await api.ask(ask).catch((e: unknown) => e)) as WorkspaceError;
    expect(error).toMatchObject({ kind: "api", status: 429, errorCode: "RATE_LIMITED" });
    expect(error.retryAt).toBeGreaterThan(Date.now());
  });

  it("reports a non-JSON gateway timeout as an HTTP error", async () => {
    const { api } = setup(new Response("<html>504 Gateway Time-out</html>", { status: 504, headers: { "Content-Type": "text/html" } }));
    await expect(api.ask(ask)).rejects.toMatchObject({ kind: "http", status: 504 });
  });
});

describe("courseChatApi.deleteConversation", () => {
  it("sends DELETE with tenant and CSRF and checks the confirmation", async () => {
    const { fetcher, api } = setup(json(shared({ conversation_id: conversationId, deleted: true })));
    await api.deleteConversation(tenantId, conversationId, "csrf-1");
    const [url, init] = fetcher.mock.calls[0];
    expect(new URL(String(url)).pathname).toBe(`/api/v1/conversations/${conversationId}`);
    expect(init?.method).toBe("DELETE");
    expect(init?.headers).toMatchObject({ "X-Tenant-Id": tenantId, "X-CSRF-Token": "csrf-1" });
  });

  it("rejects a confirmation for another conversation", async () => {
    const { api } = setup(json(shared({ conversation_id: "conv_other", deleted: true })));
    await expect(api.deleteConversation(tenantId, conversationId, "csrf-1")).rejects.toMatchObject({ kind: "invalid-response" });
  });
});

describe("courseChatApi.sendFeedback", () => {
  const result = (rating: string) => json(shared({ feedback_id: "fb-1", message_id: "msg-a1", rating, created_at: "2026-12-22T03:00:00Z" }));

  it("posts a rating, adding the wrong_source reason only to a negative one", async () => {
    const good = setup(result("positive"));
    await good.api.sendFeedback(tenantId, "msg-a1", { rating: "positive", wrongSource: true }, "csrf-1");
    expect(new URL(String(good.fetcher.mock.calls[0][0])).pathname).toBe("/api/v1/messages/msg-a1/feedback");
    expect(JSON.parse(String(good.fetcher.mock.calls[0][1]?.body))).toEqual({ rating: "positive" });
    expect(good.fetcher.mock.calls[0][1]?.headers).toMatchObject({ "X-Tenant-Id": tenantId, "X-CSRF-Token": "csrf-1" });

    const bad = setup(result("negative"));
    await bad.api.sendFeedback(tenantId, "msg-a1", { rating: "negative", wrongSource: true }, "csrf-1");
    expect(JSON.parse(String(bad.fetcher.mock.calls[0][1]?.body))).toEqual({ rating: "negative", reason: "wrong_source" });
  });

  it("rejects a reply that does not match what was sent", async () => {
    await expect(setup(result("negative")).api.sendFeedback(tenantId, "msg-a1", { rating: "positive" }, "csrf-1")).rejects.toMatchObject({ kind: "invalid-response" });
  });
});

describe("courseChatApi history", () => {
  it("lists the caller's course conversations and drops other courses", async () => {
    const other = { ...summary("conv_other"), course_id: "507f1f77bcf86cd799439099" };
    const { fetcher, api } = setup(json(shared({ items: [summary(), other], next_cursor: "c2" })));
    const page = await api.conversations(tenantId, courseId);
    expect(page.items.map(item => item.conversationId)).toEqual([conversationId]);
    expect(page.nextCursor).toBe("c2");
    const url = new URL(String(fetcher.mock.calls[0][0]));
    expect(url.pathname).toBe("/api/v1/conversations");
    expect(url.searchParams.get("course_id")).toBe(courseId);
    expect(url.searchParams.get("source_scope")).toBe("course_only");
  });

  it("reads a conversation with its messages and citations", async () => {
    const { fetcher, api } = setup(json(shared(detail)));
    const result = await api.conversation(tenantId, conversationId);
    expect(result.messages.map(m => m.role)).toEqual(["user", "assistant"]);
    expect(result.messages[1].citations).toHaveLength(1);
    expect(new URL(String(fetcher.mock.calls[0][0])).pathname).toBe(`/api/v1/conversations/${conversationId}`);
  });

  it("refuses a conversation ID that could change the path", async () => {
    const { fetcher, api } = setup(json(shared(detail)));
    await expect(api.conversation(tenantId, "../x")).rejects.toMatchObject({ kind: "invalid-response" });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
