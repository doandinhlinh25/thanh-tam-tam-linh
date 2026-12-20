import type {
  ConversationListPage,
  ConversationSummary,
} from "../features/conversationLibrary/api/conversationLibraryApi.types";
import { courseId } from "./workspaceFixtures";

export const conversationPinned: ConversationSummary = {
  conversationId: "conv-pinned-01",
  courseId,
  sourceScope: "course_only",
  title: "Ôn tập chương 1: Triết học ứng dụng",
  pinned: true,
  archived: false,
  revision: 3,
  createdAt: "2026-12-18T08:00:00.000Z",
  updatedAt: "2026-12-19T10:15:00.000Z",
  lastMessageAt: "2026-12-19T10:10:00.000Z",
};

export const conversationActive: ConversationSummary = {
  conversationId: "conv-active-02",
  courseId,
  sourceScope: "course_only",
  title: "Giải đáp bài tập tuần 2",
  pinned: false,
  archived: false,
  revision: 1,
  createdAt: "2026-12-19T09:00:00.000Z",
  updatedAt: "2026-12-19T09:30:00.000Z",
  lastMessageAt: "2026-12-19T09:28:00.000Z",
};

export const conversationNoCourse: ConversationSummary = {
  conversationId: "conv-nocourse-03",
  courseId: null,
  sourceScope: "tenant_only",
  title: null,
  pinned: false,
  archived: false,
  revision: 0,
  createdAt: "2026-12-17T07:00:00.000Z",
  updatedAt: "2026-12-17T07:05:00.000Z",
  lastMessageAt: null,
};

export const conversationArchived: ConversationSummary = {
  conversationId: "conv-archived-04",
  courseId,
  sourceScope: "course_only",
  title: "Ghi chú học kỳ trước",
  pinned: false,
  archived: true,
  revision: 4,
  createdAt: "2026-11-10T06:00:00.000Z",
  updatedAt: "2026-12-01T12:00:00.000Z",
  lastMessageAt: "2026-11-12T11:00:00.000Z",
};

export function conversationListPage(
  items: ConversationSummary[] = [conversationPinned, conversationActive, conversationNoCourse],
  nextCursor: string | null = null,
): ConversationListPage {
  return {
    items,
    nextCursor,
    order: "pinned_then_created_desc",
  };
}

export const sampleExportJson = JSON.stringify(
  {
    conversation: conversationPinned,
    messageCount: 2,
    citationMode: "historical_labels_without_snippets",
    messages: [
      {
        messageId: "msg-1",
        role: "user",
        content: "Tóm tắt chương 1 giúp tôi",
        createdAt: "2026-12-18T08:00:00.000Z",
        status: "completed",
        citations: [],
      },
      {
        messageId: "msg-2",
        role: "assistant",
        content: "Chương 1 trình bày các nguyên lý nền tảng.",
        createdAt: "2026-12-18T08:00:05.000Z",
        status: "completed",
        citations: [
          {
            citationId: "cit-1",
            documentId: "doc-1",
            documentName: "giao-trinh.pdf",
            pageFrom: 1,
            pageTo: 3,
          },
        ],
      },
    ],
  },
  null,
  2,
);

export const sampleExportTxt =
  "Conversation: Ôn tập chương 1: Triết học ứng dụng\n\n[user] Tóm tắt chương 1 giúp tôi\n[assistant] Chương 1 trình bày các nguyên lý nền tảng.\n";
