import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { courseId, tenantId } from "../../../test/workspaceFixtures";
import type { Conversation, Message } from "../api/feedbackApi";
import { buildFeedbackRequest, sampleQuestion, type FeedbackIntent } from "./feedbackIntent";

const scope = { tenantId, courseId, userId: "student" };
const thread: Conversation = { id: "thread", title: "", source: "course_only", courseId };
const answer: Message = { id: "a", role: "assistant", status: "answered", createdAt: "", content: "a", citations: [] };
const question: Message = { ...answer, id: "q", role: "user", content: "q" };
const turn = { tenantId, courseId, conversationId: thread.id, questionId: "q", answerId: "a" };
const share: FeedbackIntent = { kind: "share", rating: "positive", question, comment: { kind: "keep" } };
const request = (intent: FeedbackIntent) => buildFeedbackRequest(scope, thread, answer, intent);
beforeEach(() => {
  for (const key of ["VITE_DOCUMENT_READS_ENABLED", "VITE_REAL_AUTH_ENABLED", "VITE_FEEDBACK_REVIEW_ENABLED"]) vi.stubEnv(key, "true");
  vi.stubEnv("VITE_FEEDBACK_SAMPLE_TURNS", JSON.stringify([turn]));
});
afterEach(() => { vi.unstubAllEnvs(); });
it("preserves consent and comment for rating-only changes, withdraws explicitly and clears only by request", () => {
  expect(request({ kind: "rating", rating: "positive" })).toStrictEqual({ rating: "positive" });
  const save = { kind: "private", rating: "negative" } as const;
  expect(request({ ...save, comment: { kind: "keep" } })).toStrictEqual({ rating: "negative", shareForReview: false });
  expect(request({ ...save, comment: { kind: "clear" } })).toStrictEqual({ rating: "negative", shareForReview: false, comment: "" });
  expect(request(share)).toStrictEqual({ rating: "positive", shareForReview: true });
  for (const length of [1999, 2000]) {
    const value = "🌱".repeat(length);
    expect(request({ ...share, comment: { kind: "replace", value } }).comment).toBe(value);
  }
  for (const value of ["  ", "a".repeat(2001)]) expect(() => request({ ...share, comment: { kind: "replace", value } })).toThrow();
});
it.each(["", "bad", "{}", JSON.stringify([turn, turn]), JSON.stringify([{ ...turn, questionId: "other" }])])("rejects absent, malformed or ambiguous mappings (%#)", raw => {
  vi.stubEnv("VITE_FEEDBACK_SAMPLE_TURNS", raw);
  expect(() => request(share)).toThrow();
});
it("binds sharing to the exact local course turn and official source limit", () => {
  const find = (m: Message, t = thread) => sampleQuestion(scope, t, m, [question]);
  expect(sampleQuestion(scope, thread, answer, [])).toBeUndefined();
  expect(sampleQuestion(scope, thread, answer, [question], "https://other.example")).toBeUndefined();
  for (const source of ["personal_only", "combined"] as const) expect(find(answer, { ...thread, source })).toBeUndefined();
  expect(find(answer, { ...thread, courseId: null })).toBeUndefined();
  expect(find(answer, { ...thread, id: "other" })).toBeUndefined();
  expect(find({ ...answer, id: "other" })).toBeUndefined();
  const citation = { official: true, first: 1, last: 1, name: "x", snippet: "y" };
  expect(find({ ...answer, citations: Array(20).fill(citation) })).toBe(question);
  expect(find({ ...answer, citations: Array(21).fill(citation) })).toBeUndefined();
  expect(find({ ...answer, citations: [{ ...citation, official: false }] })).toBeUndefined();
});
it("rejects non-local pages even with a same-origin gateway and synthetic turn configuration", () => {
  vi.stubGlobal("window", { location: { hostname: "web.example", origin: "https://web.example" } });
  try { expect(() => request(share)).toThrow(); } finally { vi.unstubAllGlobals(); }
});
