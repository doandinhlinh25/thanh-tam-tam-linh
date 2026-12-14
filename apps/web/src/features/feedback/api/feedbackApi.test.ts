import { expect, it, vi } from "vitest";
import { courseId, failure, now, secondTenantId, shared, tenantId } from "../../../test/workspaceFixtures";
import { emptyReviews, history, review, reviewPage, saved, thread } from "../../../test/feedbackFixtures";
import { createFeedbackApi, type Conversation, type Filters } from "./feedbackApi";

const scope = { tenantId, courseId, userId: "student" };
const conversation: Conversation = { id: thread.conversation_id, title: thread.title, courseId, source: "course_only" };
const filters: Filters = { page: 1, q: "", rating: "" };
function client(data: unknown) {
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(shared(data))));
  return { api: createFeedbackApi({ fetcher }), fetcher };
}
it("blocks simultaneous writes from all courses and a specific course until the first settles", async () => {
  const { items: [, answer] } = await client(history).api.messages(scope, conversation, "");
  const { api, fetcher } = client(saved);
  const intent = { kind: "rating", rating: "positive" } as const;
  let reject!: (error: Error) => void;
  fetcher.mockReturnValueOnce(new Promise<Response>((_, fail) => { reject = fail; }));
  const first = api.submit(scope, conversation, answer, intent, "csrf");
  const all = { userId: scope.userId, tenantId };
  expect(api.writeStatus(all, answer.id)).toBe("pending");
  expect(api.writeStatus({ ...scope, userId: "other" }, answer.id)).toBeUndefined();
  expect(api.writeStatus({ ...scope, tenantId: secondTenantId }, answer.id)).toBeUndefined();
  expect(client(saved).api.writeStatus(all, answer.id)).toBeUndefined();
  await expect(api.submit(all, conversation, answer, intent, "csrf")).rejects.toMatchObject({ kind: "aborted" });
  expect(fetcher).toHaveBeenCalledTimes(1);
  reject(new Error("lost"));
  await expect(first).rejects.toMatchObject({ kind: "network" });
  expect(api.writeStatus(all, answer.id)).toBeUndefined();
  await api.submit(scope, conversation, answer, intent, "csrf");
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it("enforces the original deadline before transport and never replays the write", async () => {
  const { items: [, answer] } = await client(history).api.messages(scope, conversation, "");
  const { api, fetcher } = client(saved);
  const send = () => api.submit(scope, conversation, answer, { kind: "rating", rating: "positive" }, "csrf");
  vi.useFakeTimers();
  try {
    const retryAt = Date.now() + 15000;
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify(failure("RETRY_RATE_LIMITED")), { status: 429, headers: { "Retry-After": "15" } }));
    await expect(send()).rejects.toMatchObject({ status: 429, retryAt });
    expect(api.writeStatus({ ...scope, userId: "other" }, answer.id)).toBeUndefined();
    expect(api.writeStatus({ ...scope, tenantId: secondTenantId }, answer.id)).toBeUndefined();
    vi.advanceTimersByTime(14999);
    await expect(send()).rejects.toMatchObject({ status: 429, retryAt });
    expect(api.writeStatus(scope, answer.id)).toBe(retryAt);
    vi.advanceTimersByTime(1);
    expect(api.writeStatus(scope, answer.id)).toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(1);
    await send();
    expect(fetcher).toHaveBeenCalledTimes(2);
  } finally { vi.useRealTimers(); }
});
it("sends literal review filters, keeps null rates, and reads counts without a second request", async () => {
  const { api, fetcher } = client(emptyReviews);
  const values = { q: "a & b", student: "a".repeat(100), rating: "positive" as const, from: now, to: "2026-12-13T00:00:00+07:00" };
  expect((await api.list(scope, { ...filters, ...values })).positiveRate).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [url, options] = fetcher.mock.calls[0];
  expect(url.pathname).toBe("/api/v1/tenants/" + tenantId + "/feedback");
  expect(Object.fromEntries(url.searchParams)).toEqual({ ...values, courseId, page: "1", pageSize: "10" });
  expect(options).toMatchObject({ cache: "no-store", headers: { "X-Tenant-Id": tenantId } });
});
it("blocks invalid filters before transport", async () => {
  const { api, fetcher } = client(reviewPage);
  for (const change of [{ student: "x".repeat(101) }, { q: "x".repeat(101) }, { page: 10001 }, { from: now, to: now }, { to: "2026-12-10" }]) {
    await expect(api.list(scope, { ...filters, ...change })).rejects.toMatchObject({ kind: "invalid-response" });
  }
  expect(fetcher).not.toHaveBeenCalled();
});
it("rejects inconsistent totals, mismatched detail and course, and oversized text", async () => {
  for (const change of [{ total: 2 }, { positiveRate: 100 }, { page: 2 }, { items: [{ ...review, courseId: tenantId }] }]) {
    await expect(client({ ...reviewPage, ...change }).api.list(scope, filters)).rejects.toThrow();
  }
  for (const change of [{ id: "other" }, { courseId: tenantId }, { answer: "x".repeat(16001) }]) {
    await expect(client({ ...review, ...change }).api.detail(scope, review)).rejects.toThrow();
  }
  expect((await client(reviewPage).api.list(scope, filters)).items[0]).not.toHaveProperty("answer");
});
it("keeps opaque cursors separate and rejects repeated cursors and mismatched history", async () => {
  const { api, fetcher } = client({ items: [thread], next_cursor: "next" });
  expect((await api.conversations(scope, "a+b")).next).toBe("next");
  expect(Object.fromEntries(fetcher.mock.calls[0][0].searchParams)).toEqual({ cursor: "a+b", limit: "20", course_id: courseId });
  for (const change of [{ next_cursor: "a+b" }, { conversation_id: "other" }, { source_scope: "combined" }, { messages: [history.messages[0], history.messages[0]] }]) {
    await expect(client({ ...history, ...change }).api.messages(scope, conversation, "a+b")).rejects.toThrow();
  }
});
it("writes only intentional fields, using the expected message, tenant and CSRF", async () => {
  const { items: [, answer] } = await client(history).api.messages(scope, conversation, "");
  const result = { feedback_id: review.id, message_id: answer.id, created_at: now, rating: "positive" };
  const { api, fetcher } = client(result);
  const intent = { kind: "rating", rating: "positive" } as const;
  await expect(api.submit(scope, conversation, answer, intent, "")).rejects.toThrow();
  await api.submit(scope, conversation, answer, intent, "csrf");
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [url, init] = fetcher.mock.calls[0];
  expect(url.pathname).toBe("/api/v1/messages/answer/feedback");
  expect(init).toMatchObject({ method: "POST", credentials: "include", headers: { "X-CSRF-Token": "csrf", "X-Tenant-Id": tenantId } });
  expect(JSON.parse(init.body)).toEqual({ rating: "positive" });
  await expect(client({ ...result, message_id: "other" }).api.submit(scope, conversation, answer, intent, "csrf")).rejects.toThrow();
});
