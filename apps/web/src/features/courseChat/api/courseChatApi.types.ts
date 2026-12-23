/** Shapes from contracts/openapi/chat.yaml (course_only Chat), decoded to camelCase. */

/** "conversational" is small talk (greetings, thanks): written without course evidence, so it never has citations. */
export type AnswerStatus = "answered" | "insufficient_evidence" | "conversational";

export interface ChatCitation {
  citationId: string;
  documentId: string;
  documentName: string;
  pageFrom: number;
  pageTo: number;
  snippet: string;
  sourceType: "official" | "personal";
}

export interface ChatAnswer {
  conversationId: string;
  messageId: string;
  status: AnswerStatus;
  answer: string;
  citations: ChatCitation[];
  latencyMs: number;
}

export interface ConversationSummary {
  conversationId: string;
  courseId: string | null;
  title: string | null;
  createdAt: string;
  updatedAt: string;
  lastMessageAt: string | null;
}

export interface ConversationPage {
  items: ConversationSummary[];
  nextCursor: string | null;
}

export interface ChatMessage {
  messageId: string;
  role: "user" | "assistant";
  content: string;
  status: AnswerStatus | null;
  citations: ChatCitation[];
  createdAt: string;
  /** The caller's own stored rating, restored after a reload. */
  feedback?: AnswerFeedback;
}

export interface ConversationDetail {
  conversationId: string;
  courseId: string | null;
  title: string | null;
  messages: ChatMessage[];
  nextCursor: string | null;
}

export type Rating = "positive" | "negative";

export interface AnswerFeedback {
  rating: Rating;
  /** Only with a negative rating; flags the answer's sources for lecturer review. */
  wrongSource?: boolean;
}

export interface AskInput {
  tenantId: string;
  courseId: string;
  question: string;
  conversationId?: string;
  /** UUIDv4 kept for one question so a resend can never create a second answer. */
  idempotencyKey: string;
  csrfToken: string;
}

export interface CourseChatApi {
  ask(input: AskInput, signal?: AbortSignal): Promise<ChatAnswer>;
  conversations(tenantId: string, courseId: string, cursor?: string, signal?: AbortSignal): Promise<ConversationPage>;
  conversation(tenantId: string, conversationId: string, signal?: AbortSignal): Promise<ConversationDetail>;
  deleteConversation(tenantId: string, conversationId: string, csrfToken: string, signal?: AbortSignal): Promise<void>;
  sendFeedback(tenantId: string, messageId: string, feedback: AnswerFeedback, csrfToken: string, signal?: AbortSignal): Promise<void>;
}
