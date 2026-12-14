import { course, courseId, now, tenantId } from "./workspaceFixtures";

// Synthetic data for Vitest and intercepted Playwright requests only.
export const turn = { tenantId, courseId, conversationId: "thread", questionId: "question", answerId: "answer" };
export const thread = { conversation_id: turn.conversationId, course_id: courseId, title: "Khóa chính", source_scope: "course_only", created_at: now, updated_at: now };
export const question = { message_id: turn.questionId, role: "user", content: "Khóa chính là gì?", created_at: now, citations: [] };
export const citation = { citation_id: "cit", evidence_id: "ev", document_id: "doc", document_name: "Bài giảng.pdf", page_from: 1, page_to: 2, source_type: "official", snippet: "Mỗi hàng có mã duy nhất." };
export const answer = { message_id: turn.answerId, role: "assistant", content: "Khóa xác định một hàng.", status: "answered", created_at: now, citations: [citation] };
export const history = { ...thread, messages: [question, answer], next_cursor: null };
export const review = { id: "feedback-1", courseId, course: course.name, student: "Học viên 123", rating: "positive", question: question.content,
  answer: answer.content, source: "Bài giảng.pdf (tr. 1–2)", sources: [{ documentId: "doc", documentName: citation.document_name, citationId: "cit", pageFrom: 1, pageTo: 2 }],
  category: "unknown", reason: null, comment: "Ví dụ rõ ràng", createdAt: now, sharedAt: now, updatedAt: null };
export const reviewPage = { items: [review], total: 1, positive: 1, negative: 0, positiveRate: 1, page: 1, pageSize: 10, totalPages: 1,
  hasPreviousPage: false, hasNextPage: false, scopeFingerprint: "scope", asOf: now };
export const emptyReviews = { ...reviewPage, items: [], total: 0, positive: 0, positiveRate: null, totalPages: 0 };
export const saved = { feedback_id: review.id, message_id: answer.message_id, rating: "positive", created_at: now };
