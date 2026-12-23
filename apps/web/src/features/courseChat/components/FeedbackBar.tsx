import { useState } from "react";
import type { AnswerFeedback } from "../api/courseChatApi.types";

interface Props {
  value?: AnswerFeedback;
  /** Only answers that cite sources can have wrong ones. */
  canReportSource: boolean;
  onRate: (feedback: AnswerFeedback) => Promise<void>;
}

export function FeedbackBar({ value, canReportSource, onRate }: Props) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function rate(feedback: AnswerFeedback) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await onRate(feedback);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="chat-feedback" role="group" aria-label="Đánh giá câu trả lời">
      <button type="button" aria-pressed={value?.rating === "positive"} disabled={busy} onClick={() => void rate({ rating: "positive" })}>Hữu ích</button>
      <button type="button" aria-pressed={value?.rating === "negative"} disabled={busy} onClick={() => void rate({ rating: "negative" })}>Chưa tốt</button>
      {canReportSource && value?.rating === "negative" && (
        <button type="button" aria-pressed={Boolean(value.wrongSource)} disabled={busy} onClick={() => void rate({ rating: "negative", wrongSource: true })}>Nguồn trích dẫn sai</button>
      )}
      {failed ? <span role="alert">Chưa gửi được đánh giá. Hãy thử lại.</span> : value && !busy && <span role="status">Đã ghi nhận</span>}
    </div>
  );
}
