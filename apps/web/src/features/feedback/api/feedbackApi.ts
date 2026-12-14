import { buildFeedbackRequest, type FeedbackIntent } from "../model/feedbackIntent";
import { FeedbackRequests, requestKey } from "./feedbackRequests";
import type { HttpOptions } from "../../../shared/api/httpTransport";
import type { Scope } from "../../workspace/api/workspaceApi.types";
import { array, bool, count, id, instant, invalid, match, nullableInstant, object, segment, text, unique, workspaceRequest } from "../../workspace/api/workspaceRequest";

export type Rating = "positive" | "negative";
export type Filters = { q: string; student?: string; rating: Rating | ""; from?: string; to?: string; page: number };
export type ReviewRef = { id: string; courseId: string };
export type Conversation = { id: string; title: string; courseId: string | null; source: "course_only" | "combined" | "personal_only" };
export type Message = ReturnType<typeof decodeMessage>;
const pageSize = 10;

function key(value: unknown) {
  const result = bounded(value, 128);
  segment(result);
  return result;
}
function rating(value: unknown): Rating {
  if (value !== "positive" && value !== "negative") throw invalid();
  return value;
}
function bounded(value: unknown, limit: number) {
  const result = text(value);
  if ([...result].length > limit) throw invalid();
  return result;
}
function review(value: unknown, course?: string) {
  const item = object(value), courseId = id(item.courseId);
  match(courseId, course);
  return { id: key(item.id), courseId, course: text(item.course), student: bounded(item.student, 128),
    question: bounded(item.question, 8000), rating: rating(item.rating), createdAt: instant(item.createdAt) };
}
function conversation(value: unknown, scope: Scope): Conversation {
  const item = object(value), source = item.source_scope;
  if (source !== "course_only" && source !== "combined" && source !== "personal_only") throw invalid();
  const courseId = item.course_id === null ? null : id(item.course_id);
  if (scope.courseId && courseId !== scope.courseId) throw invalid();
  return { id: key(item.conversation_id), title: item.title === null ? "" : text(item.title), courseId, source };
}
function decodeMessage(value: unknown) {
  const item = object(value), role = item.role, status = item.status;
  if (role !== "user" && role !== "assistant") throw invalid();
  if (status != null && status !== "answered" && status !== "insufficient_evidence") throw invalid();
  const citations = array(item.citations, value => {
    const c = object(value), first = count(c.page_from, 1), last = count(c.page_to, first);
    return { name: text(c.document_name), first, last, snippet: text(c.snippet), official: c.source_type === "official" };
  });
  if (status === "insufficient_evidence" && citations.length) throw invalid();
  return { id: key(item.message_id), role, content: text(item.content), status, citations, createdAt: instant(item.created_at) };
}
function nextCursor(value: unknown, previous: string) {
  if (value === null) return null;
  if (!text(value).trim() || value === previous) throw invalid();
  return text(value);
}

const writePath = (messageId: string) => "messages/" + segment(messageId) + "/feedback";

export function createFeedbackApi(options: HttpOptions = {}) {
  const requests = new FeedbackRequests();
  const get = async (path: string, scope: Scope, signal?: AbortSignal) => {
    // Let a same-tick unmount cancel the read before sendHttp checks its signal.
    await Promise.resolve();
    return object(await requests.run(requestKey(scope, path), "GET", () =>
      workspaceRequest(options, "/api/v1/" + path, "shared", signal, scope.tenantId)));
  };
  return {
    subscribe: requests.subscribe,
    writeStatus: (scope: Scope, messageId: string) => requests.status(requestKey(scope, writePath(messageId))),
    async list(scope: Scope, filters: Filters, signal?: AbortSignal) {
      if (count(filters.page, 1) > 10000) throw invalid();
      const query = new URLSearchParams({ page: String(filters.page), pageSize: String(pageSize) });
      if (scope.courseId) query.set("courseId", id(scope.courseId));
      if (filters.q) query.set("q", bounded(filters.q, 100));
      if (filters.student) query.set("student", bounded(filters.student, 100));
      if (filters.rating) query.set("rating", rating(filters.rating));
      for (const field of ["from", "to"] as const) {
        const value = filters[field];
        if (!value) continue;
        if (!/(?:Z|[+-]\d\d:\d\d)$/.test(value)) throw invalid();
        query.set(field, instant(value));
      }
      if (filters.from && filters.to && Date.parse(filters.from) >= Date.parse(filters.to)) throw invalid();
      const data = await get('tenants/' + id(scope.tenantId) + '/feedback?' + query, scope, signal);
      const total = count(data.total), positive = count(data.positive), negative = count(data.negative);
      const page = count(data.page, 1), pages = count(data.totalPages);
      const items = unique(array(data.items, value => review(value, scope.courseId)));
      const positiveRate = data.positiveRate;
      if (!text(data.scopeFingerprint) || (positiveRate !== null && (typeof positiveRate !== "number" ||
        !Number.isFinite(positiveRate) || positiveRate < 0 || positiveRate > 1))) throw invalid();
      if (total !== positive + negative || page !== filters.page || data.pageSize !== pageSize ||
        pages !== Math.ceil(total / pageSize) || bool(data.hasNextPage) !== (page < pages) ||
        bool(data.hasPreviousPage) !== (total > 0 && page > 1) || items.length !== Math.min(pageSize, Math.max(0, total - (page - 1) * pageSize)) ||
        (filters.rating && items.some(item => item.rating !== filters.rating))) throw invalid();
      return { total, positive, negative, positiveRate, page, pageSize, items, asOf: instant(data.asOf) };
    },
    async detail(scope: Scope, ref: ReviewRef, signal?: AbortSignal) {
      match(id(ref.courseId), scope.courseId);
      const data = await get('tenants/' + id(scope.tenantId) + '/feedback/' + segment(ref.id), scope, signal);
      const item = review(data, ref.courseId);
      match(item.id, ref.id);
      return { ...item, answer: bounded(data.answer, 16000), source: text(data.source), category: text(data.category),
        reason: data.reason === null ? null : bounded(data.reason, 255), sharedAt: nullableInstant(data.sharedAt),
        comment: data.comment === null ? null : bounded(data.comment, 2000) };
    },
    async conversations(scope: Scope, cursor: string, signal?: AbortSignal) {
      const query = new URLSearchParams({ limit: "20" });
      if (scope.courseId) query.set("course_id", id(scope.courseId));
      if (cursor) query.set("cursor", cursor);
      const data = await get("conversations?" + query, scope, signal);
      return { items: unique(array(data.items, value => conversation(value, scope))), next: nextCursor(data.next_cursor, cursor) };
    },
    async messages(scope: Scope, thread: Conversation, cursor: string, signal?: AbortSignal) {
      const query = new URLSearchParams({ limit: "20" });
      if (cursor) query.set("cursor", cursor);
      const data = await get("conversations/" + segment(thread.id) + "?" + query, scope, signal);
      const current = conversation(data, scope);
      if (current.id !== thread.id || current.courseId !== thread.courseId || current.source !== thread.source) throw invalid();
      return { items: unique(array(data.messages, decodeMessage)), next: nextCursor(data.next_cursor, cursor) };
    },
    async submit(scope: Scope, thread: Conversation, message: Message, input: FeedbackIntent, csrf: string) {
      const body = buildFeedbackRequest(scope, thread, message, input, options.baseUrl);
      const path = writePath(message.id);
      return requests.run(requestKey(scope, path), "POST", async () => {
        const result = object(await workspaceRequest(options, "/api/v1/" + path, "shared", undefined, scope.tenantId, { csrf, body }));
        match(text(result.message_id), message.id);
        match(rating(result.rating), body.rating);
        return { id: key(result.feedback_id), createdAt: instant(result.created_at) };
      });
    },
  };
}

export type FeedbackApi = ReturnType<typeof createFeedbackApi>;
// Demo navigation unmounts AuthSession. Keep only scoped locks and deadlines
// for the lifetime of this page. Each write still needs the current session's CSRF.
export const feedbackApi = createFeedbackApi();
