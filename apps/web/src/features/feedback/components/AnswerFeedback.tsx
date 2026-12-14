import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { ApiError } from "../../../shared/api/apiError";
import { Button, Modal } from "../../../shared/ui/Primitives";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import { WorkspaceError } from "../../workspace/api/workspaceRequest";
import type { Scope } from "../../workspace/api/workspaceApi.types";
import { feedbackApi, type Conversation, type Message, type Rating } from "../api/feedbackApi";
import { commentLimit, type CommentEdit, type FeedbackIntent } from "../model/feedbackIntent";

function failure(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 403) return "Không được phép gửi phản hồi. Hãy kiểm tra lại phiên và quyền trong môn học.";
    if (error.status === 404) return "Câu trả lời không còn khả dụng hoặc dịch vụ chưa hỗ trợ gửi phản hồi.";
    if (error.status === 429) return "Quá nhiều yêu cầu. Vui lòng chờ trước khi gửi lại.";
    if (error.status === 400 || error.status === 422) return "Không thể lưu lựa chọn này. Kiểm tra nhận xét và quyền chia sẻ của lượt trả lời.";
    if (error.status === 503 || error.status === 504) return "Dịch vụ tạm thời chưa khả dụng. Chưa xác nhận được kết quả ghi.";
  }
  return "Chưa xác nhận được kết quả. Phản hồi có thể đã được lưu. Hãy kiểm tra kết nối trước khi gửi lại.";
}

const outcomes = {
  rating: "Đã lưu đánh giá. Lựa chọn chia sẻ được giữ nguyên.",
  private: "Đã lưu riêng tư và rút chia sẻ nếu có.",
  share: "Đã ghi nhận yêu cầu chia sẻ phản hồi mẫu.",
};
type Props = { scope: Scope; thread: Conversation; message: Message; question?: Message; courseName?: string };
export function AnswerFeedback({ scope, thread, message, question, courseName }: Props) {
  const { session } = useAuthSession();
  const write = useSyncExternalStore(feedbackApi.subscribe, () => feedbackApi.writeStatus(scope, message.id));
  const pending = write === "pending";
  const waiting = typeof write === "number";
  const group = useId();
  const [rating, setRating] = useState<Rating | null>(null);
  const [comment, setComment] = useState("");
  const [clear, setClear] = useState(false);
  const [preview, setPreview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [saved, setSaved] = useState<FeedbackIntent["kind"]>();
  const [error, setError] = useState("");
  const [fieldError, setFieldError] = useState(false);
  const returnFocus = useRef<HTMLElement | null>(null);
  const pointerSave = useRef(false);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const mounted = useRef(false);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const length = [...comment].length;
  const edit: CommentEdit = clear ? { kind: "clear" } : comment ? { kind: "replace", value: comment } : { kind: "keep" };
  const invalid = !clear && (length > commentLimit || (length > 0 && !comment.trim()) || fieldError);
  const disabled = !rating || invalid || submitting || write !== undefined;
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useLayoutEffect(() => {
    // Only a submission from this form should move focus, never a remounted write.
    // Keep the same control under the pointer throughout a double click.
    const options = { preventScroll: pointerSave.current };
    if (error) errorRef.current?.focus(options);
    else if (submitting) statusRef.current?.focus(options);
    else if (saved && document.activeElement === statusRef.current) returnFocus.current?.focus(options);
  }, [error, submitting, saved]);

  function changed() {
    setError(""); setSaved(undefined); setPreview(false); setFieldError(false);
  }
  async function submit(intent: FeedbackIntent) {
    if (disabled || feedbackApi.writeStatus(scope, message.id) !== undefined) return;
    setSubmitting(true); changed();
    try {
      await session.withCsrf(scope.userId, csrf => feedbackApi.submit(scope, thread, message, intent, csrf));
      if (!mounted.current) return;
      setSaved(intent.kind); setClear(false); setComment("");
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof ApiError && error.status === 401 && error.errorCode === "SESSION_INVALID") session.revalidate();
      else {
        if (error instanceof WorkspaceError) setFieldError(!!error.fieldErrors.comment);
        setError(failure(error));
      }
    } finally {
      if (mounted.current) setSubmitting(false);
    }
  }
  return <form className="answer-feedback" aria-label="Phản hồi cho câu trả lời" onSubmit={event => {
    event.preventDefault();
    if (rating && edit.kind === "keep" && !disabled) {
      returnFocus.current = event.nativeEvent.submitter;
      void submit({ kind: "rating", rating });
    }
  }}>
    <fieldset disabled={pending}>
      <legend>Đánh giá câu trả lời (bắt buộc)</legend>
      <div className="rating-options">
        <label><input required type="radio" name={group} checked={rating === "positive"} onChange={() => { changed(); setRating("positive"); }} /> Tích cực</label>
        <label><input required type="radio" name={group} checked={rating === "negative"} onChange={() => { changed(); setRating("negative"); }} /> Chưa tốt</label>
      </div>
      <label htmlFor={group}>Nhận xét mới (không bắt buộc)</label>
      <textarea id={group} rows={3} value={comment} disabled={clear} aria-invalid={invalid} aria-describedby={group + "-limit"}
        onChange={e => { changed(); setComment(e.target.value); }} />
      <small id={group + "-limit"}>{length}/{commentLimit} ký tự. {invalid
        ? "Nhập nhận xét hợp lệ trong giới hạn hoặc để trống." : "Để trống để giữ nhận xét cũ nếu có."}</small>
      <label className="feedback-clear"><input type="checkbox" checked={clear} disabled={!!comment}
        onChange={e => { changed(); setClear(e.target.checked); }} /> Xóa nhận xét đã lưu</label>
      <p>Chưa biết trạng thái chia sẻ trước đây. Nếu bạn đã chia sẻ, người duyệt sẽ thấy đánh giá mới. Phản hồi mới mặc định riêng tư.</p>
      {edit.kind !== "keep" && <p>Hãy chọn cách lưu nhận xét hoặc <button type="button" className="feedback-undo" onClick={() => { changed(); setClear(false); setComment(""); }}>hủy thay đổi</button> để chỉ lưu đánh giá.</p>}
      <div className="feedback-actions">
        <Button type="submit" variant="primary" disabled={disabled || edit.kind !== "keep"}
          onClick={event => {
            if (event.detail > 1) event.preventDefault();
            else pointerSave.current = event.detail === 1;
          }}>Chỉ lưu đánh giá</Button>
        <Button type="button" disabled={disabled} aria-describedby={group + "-withdraw"}
          onClick={event => {
            if (!rating || event.detail > 1) return;
            pointerSave.current = event.detail === 1;
            returnFocus.current = event.currentTarget;
            void submit({ kind: "private", rating, comment: edit });
          }}>Lưu riêng tư và rút chia sẻ nếu có</Button>
      </div>
      <p id={group + "-withdraw"}>Sau khi bạn rút chia sẻ, người duyệt sẽ không còn thấy phản hồi từ lần tải tiếp theo. Việc rút chia sẻ không thu hồi nội dung họ đã đọc.</p>
      {question ? <div className="feedback-consent">
        <strong>Chế độ thử với dữ liệu mẫu</strong>
        <p>Bạn có thể chia sẻ lượt hỏi đáp này với giảng viên và quản trị viên phụ trách môn học.</p>
        <Button type="button" disabled={disabled} aria-describedby={saved === "share" ? group + "-status" : undefined}
          onClick={event => { pointerSave.current = false; returnFocus.current = event.currentTarget; setPreview(true); }}>Xem lại và chia sẻ</Button>
      </div> : <p>Chỉ có thể bật chia sẻ cho lượt hỏi đáp mẫu đã xác định trên máy này.</p>}
    </fieldset>
    {error && <p ref={errorRef} tabIndex={-1} role="alert">{error}</p>}
    {waiting && !error && <p role="status">Vui lòng chờ trước khi gửi lại phản hồi này.</p>}
    {(pending || submitting || saved) && <p role="status" id={group + "-status"} ref={statusRef} tabIndex={-1}>
      {pending || submitting ? "Đang lưu phản hồi…" : saved && outcomes[saved]}
    </p>}
    {preview && question && rating && <Modal open title="Xem lại phản hồi mẫu" onClose={() => setPreview(false)}>
      <div className="review-detail">
        <strong>{courseName || thread.courseId}</strong>
        <p>Giảng viên, quản trị viên và chủ tổ chức có quyền sẽ thấy nội dung dưới mã học viên. Tránh ghi thông tin nhận dạng.</p>
        <h3>Câu hỏi</h3><p>{question.content}</p>
        <h3>Câu trả lời AI</h3><p>{message.content}</p>
        <h3>Nguồn trích dẫn</h3>
        {message.citations.length ? message.citations.map((c, i) => <p key={i}>{c.name} · tr. {c.first}–{c.last}</p>) : <p>Chưa có nguồn trích dẫn</p>}
        <h3>{rating === "positive" ? "Tích cực" : "Chưa tốt"}</h3>
        <p>{clear ? "Sẽ xóa nhận xét đã lưu." : comment || "Nhận xét cũ nếu có cũng sẽ được chia sẻ."}</p>
        <p>Lý do đã lưu có thể được chia sẻ cùng phản hồi. Hệ thống chưa thể hiển thị lại lý do và nhận xét cũ tại đây.</p>
        <div className="feedback-actions">
          <Button type="button" onClick={event => {
            // Let the native dialog restore focus before React removes it.
            event.currentTarget.closest("dialog")?.close();
            setPreview(false);
          }}>Hủy</Button>
          <Button type="button" variant="primary" disabled={disabled} onClick={event => {
            event.currentTarget.closest("dialog")?.close();
            void submit({ kind: "share", rating, comment: edit, question });
          }}>Đồng ý chia sẻ</Button>
        </div>
      </div>
    </Modal>}
  </form>;
}
