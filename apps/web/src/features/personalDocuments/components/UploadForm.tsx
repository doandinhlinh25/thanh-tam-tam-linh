import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { ApiError } from "../../../shared/api/apiError";
import { Button } from "../../../shared/ui/Primitives";
import { Icon } from "../../../shared/ui/Icon";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import { RetryAction } from "../../auth/components/RetryAction";
import { WorkspaceError } from "../../workspace/api/workspaceRequest";
import { formatBytes } from "../../workspace/model/readQueries";
import type { PersonalApi } from "../api/personalApi";
import type { PersonalDocument } from "../api/personalDocument";
import { fileProblem } from "../model/files";
import { problem, type Draft, type LibraryMemory } from "../model/library";
import { CourseLabel } from "./CourseLabel";

interface Props {
  api: PersonalApi;
  memory: LibraryMemory;
  update: (draft: Draft) => void;
  onDenied: (message: string) => void;
  onAccepted: (doc: PersonalDocument) => void;
}
const unknownOutcome = "Chưa xác nhận được kết quả. Kiểm tra danh sách hoặc thử lại cùng lượt tải.";

function failedDraft(attempt: Draft, error: unknown): Draft {
  const { file, label } = attempt;
  const retryAt = error instanceof WorkspaceError ? error.retryAt : undefined;
  if (error instanceof ApiError) {
    if (["IDEMPOTENCY_CONFLICT", "IDEMPOTENCY_KEY_RETIRED", "UPLOAD_CONFLICT"].includes(error.errorCode ?? "")) {
      return { message: "Lượt tải cũ đã đóng hoặc bị xung đột. Hãy kiểm tra danh sách trước khi chọn lại tệp." };
    }
    if (label && (error.status === 404 || error.errorCode === "ACCESS_DENIED")) {
      return { file, label, message: "Nhãn môn không còn khả dụng. Hãy đổi hoặc bỏ nhãn rồi gửi lại." };
    }
    if ([400, 413, 415].includes(error.status ?? 0)) return { label, message: problem(error) };
    if (error.errorCode === "CSRF_INVALID") return { ...attempt, message: "Phiên đã được kiểm tra lại. Hãy xác nhận trước khi gửi tiếp." };
    if (error.status === 429 || error.errorCode === "UPLOAD_IN_PROGRESS" || error.errorCode === "DOCUMENT_STORAGE_UNAVAILABLE") {
      return { ...attempt, message: problem(error), retryAt };
    }
  }
  return { ...attempt, message: unknownOutcome };
}

export function UploadForm({ api, memory, update, onDenied, onAccepted }: Props) {
  const { session } = useAuthSession();
  const { draft, userId } = memory;
  const { file, label, message, key } = draft;
  const [pending, setPending] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const chosen = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const request = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => request.current?.abort(), []);
  useLayoutEffect(() => { if (file) chosen.current?.focus(); }, [file]);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (request.current || (draft.retryAt ?? 0) > Date.now()) return;
    if (!file) {
      update({ label, message: fileProblem([]) }); input.current?.focus(); return;
    }
    const attempt = { file, label, key: key ?? crypto.randomUUID() };
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    // If Auth revalidates while a write is in flight, its outcome stays unknown until explicit retry.
    update({ ...attempt, message: unknownOutcome });
    try {
      const doc = await session.withCsrf(userId, csrf => api.upload({ file, courseId: label?.id, key: attempt.key }, csrf, controller.signal));
      if (!controller.signal.aborted) onAccepted(doc);
    } catch (error) {
      if (!controller.signal.aborted) {
        if (error instanceof ApiError && error.status === 401) onDenied("Phiên đăng nhập đã được kiểm tra lại. Hãy chọn tổ chức để tiếp tục.");
        else update(failedDraft(attempt, error));
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }
  return <form className="panel personal-upload" aria-label="Tải tài liệu cá nhân" onSubmit={submit}>
    <fieldset disabled={pending}>
      <legend>Tải lên cho riêng tôi</legend>
      <p id="personal-limit">Một tệp PDF hoặc DOCX, tối đa 20 MiB. Chỉ bạn xem được; AI không dùng tệp này.</p>
      <div className="personal-upload-grid">
        <div className="personal-upload-file">
          <span className="personal-upload-step">Tệp</span>
          {file ? <div className="personal-chosen" tabIndex={-1} ref={chosen}>
            <strong>{file.name}</strong><small>{formatBytes(file.size)}</small>
          </div> :
            <label className={`personal-picker${dragging ? " is-dragging" : ""}`}
              onDragOver={event => { event.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={event => {
                event.preventDefault(); setDragging(false);
                const files = event.dataTransfer.files;
                const issue = fileProblem(files);
                update({ label, file: issue ? undefined : files[0], message: issue });
              }}>
              <span className="personal-picker-icon" aria-hidden="true"><Icon name="upload" size={18} /></span>
              <span className="personal-picker-text">Chọn tệp PDF hoặc DOCX<small aria-hidden="true">hoặc kéo thả tệp vào đây</small></span>
              <input type="file" id="personal-file" aria-label="Chọn tệp PDF hoặc DOCX" ref={input} accept=".pdf,.docx"
                aria-required="true" aria-invalid={!!message} aria-describedby="personal-limit" aria-errormessage={message ? "personal-problem" : undefined}
                onChange={event => {
                  const files = event.target.files ?? [];
                  const issue = fileProblem(files);
                  update({ label, file: issue ? undefined : files[0], message: issue });
                  event.target.value = "";
                }} />
            </label>}
        </div>
        {key ? <div className="personal-label"><span className="personal-upload-step">Nhãn môn học</span><span>{label?.name ?? "Không gắn nhãn"}</span></div> :
          <CourseLabel scope={memory} value={label} onChange={next => update({ file, label: next })} />}
      </div>
      <div className="personal-actions personal-upload-actions">
        {key && !pending ? <RetryAction retryAt={draft.retryAt} onRetry={() => submit()}>Thử lại cùng lượt tải</RetryAction>
          : <Button type="submit" variant="primary" icon="upload">{pending ? "Đang gửi…" : "Tải lên"}</Button>}
        {file && <Button type="button" variant="ghost" onClick={() => {
          update({ label }); requestAnimationFrame(() => input.current?.focus());
        }}>{key ? "Bỏ lượt tải này" : "Bỏ chọn tệp"}</Button>}
      </div>
    </fieldset>
    <small>Nếu rời trang khi chưa rõ kết quả, hãy kiểm tra danh sách trước khi gửi lại để tránh tạo bản trùng.</small>
    {pending ? <p role="status">Đang gửi tệp. Rời trang sẽ không hủy thao tác trên máy chủ.</p>
      : message && <p role="alert" id="personal-problem">{message}</p>}
  </form>;
}
