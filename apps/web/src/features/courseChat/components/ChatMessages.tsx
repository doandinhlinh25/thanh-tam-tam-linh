import { lazy, Suspense } from "react";
import type { AnswerFeedback, AnswerStatus, ChatCitation } from "../api/courseChatApi.types";
import { FeedbackBar } from "./FeedbackBar";

/** Loaded with the first answer: the Markdown and formula code is large and only needed here. */
const AnswerMarkdown = lazy(() => import("./AnswerMarkdown"));

export interface ThreadMessage {
  key: string;
  /** Stored rating from the server; a rating made in this session takes precedence. */
  feedback?: AnswerFeedback;
  role: "user" | "assistant";
  content: string;
  status: AnswerStatus | null;
  citations: ChatCitation[];
}

function pages(citation: ChatCitation) {
  return citation.pageFrom === citation.pageTo ? `trang ${citation.pageFrom}` : `trang ${citation.pageFrom}–${citation.pageTo}`;
}

export function CitationList({ citations }: { citations: ChatCitation[] }) {
  return (
    <section className="chat-sources" aria-label="Nguồn trích dẫn">
      <p className="chat-sources-title">Nguồn ({citations.length})</p>
      <ol>
        {citations.map((citation, index) => (
          <li key={citation.citationId}>
            <details>
              <summary>
                <span className="chat-source-index">[{index + 1}]</span>
                <span className="chat-source-name">{citation.documentName}</span>
                <span className="chat-source-pages">{pages(citation)}</span>
                {citation.sourceType === "personal" && <span className="chat-source-tag">Tài liệu cá nhân</span>}
              </summary>
              <blockquote>{citation.snippet}</blockquote>
            </details>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Questions stay plain text; answers are rendered as Markdown without raw HTML (see AnswerMarkdown). */
export function MessageBubble({ message, feedback, onRate }: {
  message: ThreadMessage;
  feedback?: AnswerFeedback;
  onRate: (messageId: string, feedback: AnswerFeedback) => Promise<void>;
}) {
  if (message.role === "user") {
    return <article className="chat-msg chat-msg-user" aria-label="Câu hỏi của bạn"><p>{message.content}</p></article>;
  }
  const refused = message.status === "insufficient_evidence";
  return (
    <article className={`chat-msg chat-msg-ai${refused ? " chat-msg-refused" : ""}`} aria-label={refused ? "Trợ lý chưa đủ thông tin" : "Câu trả lời của trợ lý"}>
      {refused && <p className="chat-msg-flag">Chưa đủ thông tin trong tài liệu môn học</p>}
      <Suspense fallback={<p>{message.content}</p>}><AnswerMarkdown text={message.content} /></Suspense>
      {refused && <p className="chat-msg-hint">Gợi ý: hỏi cụ thể về nội dung có trong tài liệu, ví dụ nêu tên chương hoặc khái niệm. Câu hỏi kiến thức nằm ngoài tài liệu sẽ không được trả lời.</p>}
      {message.citations.length > 0 && <CitationList citations={message.citations} />}
      <FeedbackBar value={feedback ?? message.feedback} canReportSource={message.citations.length > 0} onRate={next => onRate(message.key, next)} />
    </article>
  );
}
