import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ApiError } from "../../../shared/api/apiError";
import { Button, Modal } from "../../../shared/ui/Primitives";
import { RetryAction } from "../../auth/components/RetryAction";
import { WorkspaceError } from "../../workspace/api/workspaceRequest";
import { ReadError } from "../../workspace/components/ReadError";
import { formatBytes, formatInstant, isProcessing, readOptions, usePageVisible } from "../../workspace/model/readQueries";
import type { PersonalApi } from "../api/personalApi";
import type { PersonalDocument, Processing } from "../api/personalDocument";
import { downloadName, originalAvailable } from "../model/files";
import { problem, stateLabel } from "../model/library";

function Original({ api, doc, onMissing }: { api: PersonalApi; doc: PersonalDocument; onMissing: () => void }) {
  const [preview, setPreview] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const request = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => request.current?.abort(), []);
  useLayoutEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  async function read(view: boolean) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setError(undefined);
    try {
      const blob = await api.content(doc, controller.signal);
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      if (view) setPreview(url);
      else {
        const link = document.createElement("a");
        link.href = url; link.download = downloadName(doc);
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 0);
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      setPreview(undefined);
      if (cause instanceof ApiError && cause.status === 404 && cause.errorCode !== "DOCUMENT_SOURCE_MISSING") onMissing();
      else setError(cause);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  const waitUntil = error instanceof WorkspaceError ? error.retryAt : undefined;
  return <section>
    <div className="personal-actions">
      {doc.format === "PDF" && (preview ? <Button onClick={() => setPreview(undefined)}>Đóng bản xem</Button>
        : <Button icon="eye" disabled={busy || !!waitUntil} onClick={() => void read(true)}>Xem PDF</Button>)}
      <Button icon="download" variant="primary" disabled={busy || !!waitUntil} onClick={() => void read(false)}>Tải bản gốc</Button>
    </div>
    {busy && <p role="status">Đang lấy bản gốc…</p>}
    {!!error && <p role="alert">{problem(error)}</p>}
    {waitUntil && <RetryAction retryAt={waitUntil} onRetry={async () => setError(undefined)}>Tiếp tục</RetryAction>}
    {preview && <object className="personal-pdf" data={preview} type="application/pdf" aria-label="Xem trước PDF">
      Trình duyệt không hỗ trợ xem PDF tại đây. Hãy chọn Tải bản gốc.
    </object>}
  </section>;
}

export function shouldPoll(state?: Processing) {
  return !!state && state.pollAfterSeconds === 5 && !state.blocked && state.reasonCode !== "WORKER_NOT_READY" &&
    isProcessing(state.document.uiStatus);
}
const stages = new Map([
  ["uploading", "Đang lưu tệp"], ["dispatch_pending", "Chờ chuyển đến bộ xử lý"], ["queued", "Đang xếp hàng"],
  ["processing", "Đang xử lý"], ["extracting", "Đang trích xuất"], ["chunking", "Đang chia đoạn"],
  ["embedding", "Đang mã hóa nội dung"], ["indexing", "Đang lập chỉ mục"],
]);
function statusText(data: Processing) {
  if (data.blocked) return "Không chuyển được tệp đến bộ xử lý. Vui lòng liên hệ hỗ trợ.";
  if (data.reasonCode === "WORKER_NOT_READY" || (!data.processingAvailable && data.document.status === "UPLOADED")) {
    return "Đã lưu bản gốc. Chưa thể xử lý nội dung.";
  }
  if (data.leaseExpired) return "Bộ xử lý đã ngừng phản hồi.";
  if (data.document.status === "FAILED_UPLOAD") return "Chưa lưu được bản gốc. Nếu không còn lượt tải cũ, hãy kiểm tra danh sách trước khi gửi lại.";
  if (data.document.status === "FAILED") return "Không xử lý được nội dung. Bạn vẫn có thể tải bản gốc.";
  return stages.get(data.stage) ?? stateLabel(data.document);
}

interface Props {
  api: PersonalApi;
  scopeKey: readonly string[];
  documentId: string;
  onClose: () => void;
  onMissing: () => void;
  onRemove: (doc: PersonalDocument) => void;
  refreshList: () => void;
}

export function PersonalDetails({ api, scopeKey, documentId, onClose, onMissing, onRemove, refreshList }: Props) {
  const visible = usePageVisible();
  const detail = useQuery({ ...readOptions, queryKey: [...scopeKey, "detail", documentId],
    queryFn: ({ signal }) => api.detail(documentId, signal) });
  const processing = useQuery<Processing>({ ...readOptions, queryKey: [...scopeKey, "processing", documentId],
    enabled: query => detail.isSuccess && visible && query.state.status !== "error",
    queryFn: ({ signal }) => api.processing(documentId, signal),
    refetchInterval: query => visible && query.state.status === "success" && shouldPoll(query.state.data) ? 5000 : false,
    refetchIntervalInBackground: false,
  });
  const doc = processing.data?.document ?? detail.data;
  const error = detail.error ?? processing.error;
  const missing = error instanceof ApiError && error.status === 404;
  const previousStatus = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (missing) onMissing();
    else if (doc && previousStatus.current && doc.status !== previousStatus.current) refreshList();
    previousStatus.current = doc?.status;
  }, [missing, doc, onMissing, refreshList]);
  return <Modal open title="Chi tiết tệp cá nhân" size="large" onClose={onClose}>
    {detail.isError ? <ReadError error={detail.error} onRetry={() => void detail.refetch()} />
      : !doc ? <p role="status">Đang tải chi tiết…</p> : !missing && <div className="personal-detail">
        <h3>{doc.fileName}</h3>
        <p>{doc.format} · {formatBytes(doc.byteSize)} · {doc.courseId ? "Đã gắn nhãn môn" : "Không gắn nhãn"}</p>
        <dl className="live-metrics">
          <div><dt>Ngày tải lên</dt><dd>{formatInstant(doc.uploadedAt)}</dd></div>
          <div><dt>Số trang</dt><dd>{doc.pageCount ?? "Chưa có dữ liệu"}</dd></div>
          <div><dt>Số đoạn</dt><dd>{doc.chunkCount ?? "Chưa có dữ liệu"}</dd></div>
        </dl>
        {processing.isError ? <ReadError error={processing.error} onRetry={() => void processing.refetch()} /> : <>
          <p role="status">{processing.data ? statusText(processing.data) : "Đang kiểm tra trạng thái…"}</p>
          <Button icon="refresh" disabled={processing.isFetching} onClick={() => void processing.refetch()}>Kiểm tra trạng thái</Button>
        </>}
        {originalAvailable(doc) && <Original api={api} doc={doc} onMissing={onMissing} />}
        <Button variant="danger" icon="trash" onClick={() => onRemove(doc)}>Xóa tệp</Button>
      </div>}
  </Modal>;
}
