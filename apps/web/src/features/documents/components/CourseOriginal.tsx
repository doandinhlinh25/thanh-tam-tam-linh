import { useLayoutEffect, useRef, useState } from "react";
import { ApiError } from "../../../shared/api/apiError";
import { PdfPreview, saveBlob } from "../../../shared/ui/PdfPreview";
import { Button } from "../../../shared/ui/Primitives";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import type { DocumentReference, Scope } from "../../workspace/api/workspaceApi.types";
import { courseContentApi as defaultApi, type CourseContentApi } from "../api/courseContentApi";

interface Props {
  scope: Scope;
  reference: DocumentReference;
  fileName: string;
  byteSize: number;
  api?: CourseContentApi;
}

function describe(error: unknown): string {
  if (!(error instanceof ApiError)) return "Không lấy được tệp. Hãy thử lại.";
  if (error.errorCode === "DOCUMENT_SOURCE_MISSING") return "Tài liệu này không còn tệp gốc để xem.";
  if (error.errorCode === "VERSION_CONFLICT" || error.kind === "invalid-response") return "Tài liệu vừa thay đổi. Hãy đóng rồi mở lại chi tiết.";
  if (error.status === 401) return "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.";
  if (error.status === 403) return "Bạn không còn quyền xem tài liệu của môn học này.";
  if (error.status === 404) return "Không tìm thấy tài liệu. Tài liệu có thể đã bị xóa.";
  if (error.status === 503) return "Kho tài liệu tạm thời không sẵn sàng. Hãy thử lại sau.";
  return "Không lấy được tệp. Hãy thử lại.";
}

/** Keeps the download name printable and ending in .pdf. */
export function pdfName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop()!.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069:*?"<>|]/g, "").trim();
  const stem = base.toLowerCase().endsWith(".pdf") ? base.slice(0, -4) : base;
  return (Array.from(stem.replace(/^\.+|[. ]+$/g, "")).slice(0, 100).join("") || "tai-lieu") + ".pdf";
}

export function CourseOriginal({ scope, reference, fileName, byteSize, api = defaultApi }: Props) {
  const { session } = useAuthSession();
  const [preview, setPreview] = useState<Blob>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => request.current?.abort(), []);

  async function read(view: boolean) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setError("");
    try {
      const blob = await api.content(scope.tenantId, reference.courseId, reference.id, byteSize, controller.signal);
      if (controller.signal.aborted) return;
      if (view) setPreview(blob);
      else saveBlob(blob, pdfName(fileName));
    } catch (failure) {
      if (controller.signal.aborted) return;
      setPreview(undefined);
      setError(describe(failure));
      if (failure instanceof ApiError && failure.status === 401) session.revalidate();
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <section className="detail-section course-original">
      <h4>Tệp gốc</h4>
      <div className="live-detail-actions">
        {preview ? <Button onClick={() => setPreview(undefined)}>Đóng bản xem</Button>
          : <Button icon="eye" disabled={busy} onClick={() => void read(true)}>Xem PDF</Button>}
        <Button icon="download" disabled={busy} onClick={() => void read(false)}>Tải về</Button>
      </div>
      {busy && <p role="status" className="muted-copy">Đang lấy tệp…</p>}
      {error && <p role="alert" className="live-notice">{error}</p>}
      {preview && <PdfPreview file={preview} />}
    </section>
  );
}
