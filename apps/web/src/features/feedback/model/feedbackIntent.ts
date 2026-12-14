import type { Scope } from "../../workspace/api/workspaceApi.types";
import { invalid } from "../../workspace/api/workspaceRequest";
import { sampleTurns } from "../../workspace/config/workspaceConfig";
import type { Conversation, Message, Rating } from "../api/feedbackApi";

export type CommentEdit = { kind: "keep" } | { kind: "replace"; value: string } | { kind: "clear" };
export type FeedbackIntent =
  | { kind: "rating"; rating: Rating }
  | { kind: "private"; rating: Rating; comment: CommentEdit }
  | { kind: "share"; rating: Rating; comment: CommentEdit; question: Message };
export type FeedbackRequest = { rating: Rating; comment?: string; shareForReview?: boolean };
export const commentLimit = 2000;

export function sampleQuestion(scope: Scope, thread: Conversation, answer: Message, messages: Message[], gateway?: string) {
  if (thread.source !== "course_only" || !thread.courseId || (scope.courseId && scope.courseId !== thread.courseId) ||
      answer.role !== "assistant" || answer.citations.length > 20 || answer.citations.some(c => !c.official)) return;
  const turn = sampleTurns(gateway).find(item => item.tenantId === scope.tenantId && item.courseId === thread.courseId &&
    item.conversationId === thread.id && item.answerId === answer.id);
  return turn && messages.find(message => message.role === "user" && message.id === turn.questionId);
}

/** Omission preserves the existing field. Only an explicit clear sends an empty string. */
export function buildFeedbackRequest(scope: Scope, thread: Conversation, message: Message, intent: FeedbackIntent, gateway?: string): FeedbackRequest {
  if (message.role !== "assistant" || (scope.courseId && scope.courseId !== thread.courseId) ||
      (intent.rating !== "positive" && intent.rating !== "negative")) throw invalid();
  const result: FeedbackRequest = { rating: intent.rating };
  if (intent.kind === "rating") return result;
  if (intent.kind === "share" && !sampleQuestion(scope, thread, message, [intent.question], gateway)) throw invalid();
  result.shareForReview = intent.kind === "share";
  if (intent.comment.kind === "clear") result.comment = "";
  if (intent.comment.kind === "replace") {
    const { value } = intent.comment;
    if (!value.trim() || [...value].length > commentLimit) throw invalid();
    result.comment = value;
  }
  return result;
}
