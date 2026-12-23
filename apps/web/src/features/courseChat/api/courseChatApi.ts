import { sendHttp, type HttpOptions } from "../../../shared/api/httpTransport";
import {
  array,
  count,
  instant,
  invalid,
  nullableInstant,
  object,
  readWorkspaceResponse,
  text,
  WorkspaceError,
} from "../../workspace/api/workspaceRequest";
import type {
  AnswerFeedback,
  AnswerStatus,
  ChatAnswer,
  ChatCitation,
  ChatMessage,
  ConversationDetail,
  ConversationSummary,
  CourseChatApi,
} from "./courseChatApi.types";

export const MAX_QUESTION_LENGTH = 4000;
const OBJECT_ID = /^[a-fA-F0-9]{24}$/;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_ID_LENGTH = 128;
const MAX_CURSOR_LENGTH = 2048;

const validation = () => new WorkspaceError("api", 400, "VALIDATION_ERROR");

function tenant(id: string) {
  if (!OBJECT_ID.test(id)) throw validation();
  return id;
}

function course(id: string) {
  if (!OBJECT_ID.test(id)) throw validation();
  return id;
}

/** Server IDs are opaque: bounded, printable, and always URL-encoded. */
function opaqueId(value: unknown): string {
  const id = text(value);
  if (!id || id.length > MAX_ID_LENGTH || /[\s/\\?#\u0000-\u001f]/.test(id)) throw invalid();
  return id;
}

function csrfToken(value: string) {
  if (!value.trim() || value.length > 256 || /[\r\n]/.test(value)) throw new WorkspaceError("api", 403, "CSRF_INVALID");
  return value;
}

function nullableText(value: unknown) {
  return value === null || value === undefined ? null : text(value);
}

function status(value: unknown): AnswerStatus {
  if (value !== "answered" && value !== "insufficient_evidence" && value !== "conversational") throw invalid();
  return value;
}

function decodeCitation(raw: unknown): ChatCitation {
  const item = object(raw);
  const pageFrom = count(item.page_from, 1);
  const pageTo = count(item.page_to, 1);
  if (pageTo < pageFrom) throw invalid();
  const sourceType = item.source_type;
  if (sourceType !== "official" && sourceType !== "personal") throw invalid();
  const snippet = text(item.snippet);
  if (!snippet) throw invalid();
  return {
    citationId: opaqueId(item.citation_id),
    documentId: opaqueId(item.document_id),
    documentName: text(item.document_name),
    pageFrom,
    pageTo,
    snippet,
    sourceType,
  };
}

function decodeAnswer(raw: unknown): ChatAnswer {
  const data = object(raw);
  const result = status(data.status);
  const answer = text(data.answer);
  if (!answer) throw invalid();
  const citations = array(data.citations, decodeCitation);
  // A knowledge answer must cite its sources; a refusal or small talk must not show any.
  if (result === "answered" ? citations.length === 0 : citations.length > 0) throw invalid();
  const pipeline = object(data.pipeline);
  return {
    conversationId: opaqueId(data.conversation_id),
    messageId: opaqueId(data.message_id),
    status: result,
    answer,
    citations,
    latencyMs: count(pipeline.latency_ms, 0),
  };
}

function decodeSummary(raw: unknown): ConversationSummary {
  const item = object(raw);
  return {
    conversationId: opaqueId(item.conversation_id),
    courseId: item.course_id === null ? null : text(item.course_id),
    title: nullableText(item.title),
    createdAt: instant(item.created_at),
    updatedAt: instant(item.updated_at),
    lastMessageAt: nullableInstant(item.last_message_at ?? null),
  };
}

function cursorOf(value: unknown) {
  const cursor = nullableText(value);
  if (cursor !== null && (!cursor || cursor.length > MAX_CURSOR_LENGTH)) throw invalid();
  return cursor;
}

/** `my_feedback` is null for unrated and user messages, and absent on older Chat builds. */
function decodeFeedback(raw: unknown): AnswerFeedback | undefined {
  if (raw === null || raw === undefined) return undefined;
  const item = object(raw);
  if (item.rating !== "positive" && item.rating !== "negative") throw invalid();
  if (item.reason !== null && typeof item.reason !== "string") throw invalid();
  return item.rating === "negative" && item.reason === "wrong_source" ? { rating: "negative", wrongSource: true } : { rating: item.rating };
}

function decodeMessage(raw: unknown): ChatMessage {
  const item = object(raw);
  const role = item.role;
  if (role !== "user" && role !== "assistant") throw invalid();
  return {
    messageId: opaqueId(item.message_id),
    role,
    content: text(item.content),
    status: item.status === null || item.status === undefined ? null : status(item.status),
    citations: array(item.citations, decodeCitation),
    createdAt: instant(item.created_at),
    ...(role === "assistant" && decodeFeedback(item.my_feedback) ? { feedback: decodeFeedback(item.my_feedback) } : {}),
  };
}

function decodeDetail(raw: unknown): ConversationDetail {
  const data = object(raw);
  return {
    conversationId: opaqueId(data.conversation_id),
    courseId: data.course_id === null ? null : text(data.course_id),
    title: nullableText(data.title),
    messages: array(data.messages, decodeMessage),
    nextCursor: cursorOf(data.next_cursor),
  };
}

export function createCourseChatApi(options: HttpOptions = {}): CourseChatApi {
  const read = async (path: string, tenantId: string, signal?: AbortSignal) => {
    const response = await sendHttp(path, { method: "GET", cache: "no-store", signal, headers: { "X-Tenant-Id": tenant(tenantId) } }, options);
    return readWorkspaceResponse(response, "shared", signal);
  };

  return {
    async ask(input, signal) {
      const question = input.question.trim();
      if (!question || question.length > MAX_QUESTION_LENGTH) throw validation();
      if (!UUID_V4.test(input.idempotencyKey)) throw invalid();
      const csrf = csrfToken(input.csrfToken);
      const body: Record<string, string> = { question };
      if (input.conversationId) body.conversation_id = opaqueId(input.conversationId);
      const response = await sendHttp(`/api/v1/courses/${course(input.courseId)}/chat`, {
        method: "POST",
        cache: "no-store",
        signal,
        headers: {
          "Content-Type": "application/json",
          "X-Tenant-Id": tenant(input.tenantId),
          "X-CSRF-Token": csrf,
          "Idempotency-Key": input.idempotencyKey,
        },
        body: JSON.stringify(body),
      }, options);
      return decodeAnswer(await readWorkspaceResponse(response, "shared", signal));
    },

    async conversations(tenantId, courseId, cursor, signal) {
      const params = new URLSearchParams({ course_id: course(courseId), source_scope: "course_only", limit: "30" });
      if (cursor) {
        if (cursor.length > MAX_CURSOR_LENGTH) throw invalid();
        params.set("cursor", cursor);
      }
      const data = object(await read(`/api/v1/conversations?${params}`, tenantId, signal));
      const items = array(data.items, decodeSummary);
      return { items: items.filter(item => item.courseId === courseId), nextCursor: cursorOf(data.next_cursor) };
    },

    async conversation(tenantId, conversationId, signal) {
      const id = opaqueId(conversationId);
      return decodeDetail(await read(`/api/v1/conversations/${encodeURIComponent(id)}?limit=100`, tenantId, signal));
    },

    async deleteConversation(tenantId, conversationId, csrf, signal) {
      const id = opaqueId(conversationId);
      const response = await sendHttp(`/api/v1/conversations/${encodeURIComponent(id)}`, {
        method: "DELETE",
        cache: "no-store",
        signal,
        headers: { "X-Tenant-Id": tenant(tenantId), "X-CSRF-Token": csrfToken(csrf) },
      }, options);
      const data = object(await readWorkspaceResponse(response, "shared", signal));
      if (data.deleted !== true || data.conversation_id !== id) throw invalid();
    },

    async sendFeedback(tenantId, messageId, feedback: AnswerFeedback, csrf, signal) {
      const id = opaqueId(messageId);
      const { rating, wrongSource } = feedback;
      if (rating !== "positive" && rating !== "negative") throw validation();
      // The service upserts, so sending again replaces the caller's earlier rating.
      const response = await sendHttp(`/api/v1/messages/${encodeURIComponent(id)}/feedback`, {
        method: "POST",
        cache: "no-store",
        signal,
        headers: { "Content-Type": "application/json", "X-Tenant-Id": tenant(tenantId), "X-CSRF-Token": csrfToken(csrf) },
        body: JSON.stringify(wrongSource && rating === "negative" ? { rating, reason: "wrong_source" } : { rating }),
      }, options);
      const data = object(await readWorkspaceResponse(response, "shared", signal));
      if (data.message_id !== id || data.rating !== rating) throw invalid();
    },
  };
}

export const courseChatApi = createCourseChatApi();
