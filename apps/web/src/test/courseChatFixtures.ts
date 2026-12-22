import { courseId } from "./workspaceFixtures";

export const conversationId = "conv_7f3a9c";
export const idempotencyKey = "3b241101-e2bb-4255-8caf-4136c566a962";

export const citation = {
  citation_id: "cit-1",
  evidence_id: "ev-1",
  source_type: "official",
  document_id: "doc-1",
  document_name: "CS101-Chuong-1.pdf",
  page_from: 2,
  page_to: 3,
  snippet: "Khoa học máy tính nghiên cứu về tính toán.",
};

const pipeline = { variant: "A", retriever_version: "r1", reranker_version: null, llm_model: "m", prompt_version: "p1", latency_ms: 1200 };

export const answered = {
  request_id: "req-1",
  conversation_id: conversationId,
  message_id: "msg-a1",
  status: "answered",
  source_scope: "course_only",
  answer: "Chương 1 giới thiệu khoa học máy tính. [1]",
  citations: [citation],
  pipeline,
};

export const refused = {
  ...answered,
  message_id: "msg-a2",
  status: "insufficient_evidence",
  answer: "Tài liệu môn học chưa đủ thông tin để trả lời câu hỏi này.",
  citations: [],
  pipeline: { ...pipeline, llm_model: null, prompt_version: null },
};

export const conversational = {
  ...answered,
  message_id: "msg-a3",
  status: "conversational",
  answer: "Chào bạn! Hôm nay bạn muốn ôn phần nào?",
  citations: [],
  pipeline: { reason: "conversation", llm_called: true, llm_model: "m", prompt_version: "v1", latency_ms: 800 },
};

export const summary = (id = conversationId, title: string | null = "Giới thiệu môn học") => ({
  conversation_id: id,
  course_id: courseId,
  source_scope: "course_only",
  title,
  created_at: "2026-12-22T03:00:00Z",
  updated_at: "2026-12-22T03:05:00Z",
  last_message_at: "2026-12-22T03:05:00Z",
});

export const detail = {
  conversation_id: conversationId,
  course_id: courseId,
  source_scope: "course_only",
  title: "Giới thiệu môn học",
  next_cursor: null,
  created_at: "2026-12-22T03:00:00Z",
  updated_at: "2026-12-22T03:05:00Z",
  messages: [
    { message_id: "msg-u1", role: "user", content: "Chương 1 nói gì?", status: null, citations: [], created_at: "2026-12-22T03:00:00Z" },
    { message_id: "msg-a1", role: "assistant", content: answered.answer, status: "answered", citations: [citation], created_at: "2026-12-22T03:00:30Z" },
  ],
};
