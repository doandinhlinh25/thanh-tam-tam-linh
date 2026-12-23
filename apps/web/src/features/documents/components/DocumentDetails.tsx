import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Modal, StatusBadge } from "../../../shared/ui/Primitives";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import { RetryAction } from "../../auth/components/RetryAction";
import { workspaceApi } from "../../workspace/api/workspaceApi";
import type { DocumentReference, ProcessingState, Scope } from "../../workspace/api/workspaceApi.types";
import { courseDocumentDeletionEnabled, courseDocumentWritesEnabled, documentVersionsEnabled } from "../../workspace/config/workspaceConfig";
import { ReadError } from "../../workspace/components/ReadError";
import { formatBytes, formatInstant, isProcessing, readOptions, usePageVisible, workspaceKey } from "../../workspace/model/readQueries";
import { createIdempotencyKey, describeCourseWriteError, type WriteErrorPresentation } from "../model/coursePdfValidation";
import { CourseOriginal } from "./CourseOriginal";
import { DeleteDocumentSection } from "./DeleteDocumentSection";

const DocumentVersionsSection = lazy(() => import("../../documentVersions/components/DocumentVersionsSection"));

export function DocumentDetails({ scope, reference, canManage = false, onClose }: { scope: Scope; reference: DocumentReference; canManage?: boolean; onClose: () => void }) {
  const { session } = useAuthSession();
  const client = useQueryClient(), visible = usePageVisible();
  const writesEnabled = courseDocumentWritesEnabled();
  const [reprocessing, setReprocessing] = useState(false);
  const [reprocessNotice, setReprocessNotice] = useState<string | null>(null);
  const [reprocessError, setReprocessError] = useState<WriteErrorPresentation | null>(null);
  const idempotencyKeyRef = useRef<string | null>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    const retryAt = reprocessError?.retryAt;
    if (!retryAt) return;
    const delay = retryAt - Date.now();
    if (delay <= 0) {
      setReprocessError(current => (current?.retryAt === retryAt ? { ...current, retryAt: undefined } : current));
      return;
    }
    const timer = window.setTimeout(() => {
      setReprocessError(current => (current?.retryAt === retryAt ? { ...current, retryAt: undefined } : current));
    }, delay);
    return () => window.clearTimeout(timer);
  }, [reprocessError?.retryAt]);

  const detail = useQuery({ ...readOptions, queryKey: workspaceKey(scope, "document", reference), queryFn: ({ signal }) => workspaceApi.detail(scope, reference, signal) });
  const processing = useQuery<ProcessingState>({ ...readOptions, queryKey: workspaceKey(scope, "processing", reference), enabled: query => detail.isSuccess && visible && query.state.status !== "error",
    queryFn: ({ signal }) => workspaceApi.processing(scope, reference, signal),
    refetchInterval: q => visible && q.state.status === "success" && q.state.data?.pollAfterSeconds && isProcessing(q.state.data.document.uiStatus) ? q.state.data.pollAfterSeconds * 1000 : false,
    refetchIntervalInBackground: false,
  });
  const state = processing.data;
  const invalidateWorkspace = () => {
    void client.invalidateQueries({ predicate: q => q.queryKey[0] === "workspace" && q.queryKey[1] === scope.userId && q.queryKey[2] === scope.tenantId && ["documents", "dashboard"].includes(String(q.queryKey[4])) });
  };
  useEffect(() => {
    if (!state || isProcessing(state.document.uiStatus)) return;
    invalidateWorkspace();
  }, [state?.document.uiStatus, client, scope.userId, scope.tenantId]);

  const executeReprocess = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setReprocessing(true);
    setReprocessError(null);
    setReprocessNotice(null);
    const key = idempotencyKeyRef.current ?? createIdempotencyKey("reprocess");
    idempotencyKeyRef.current = key;
    try {
      const attempt = await session.withCsrf(scope.userId, csrf =>
        workspaceApi.reprocessDocument(scope, reference, csrf, key),
      );
      if (!mountedRef.current) return;
      idempotencyKeyRef.current = null;
      setReprocessNotice(`Đã xếp lịch xử lý lại tài liệu (lần thử ${attempt.attemptId}, trạng thái ${attempt.status}).`);
      invalidateWorkspace();
      void detail.refetch();
      void processing.refetch();
    } catch (error) {
      if (!mountedRef.current) return;
      const presented = describeCourseWriteError(error, "reprocess");
      if (presented.rotateKey) idempotencyKeyRef.current = null;
      setReprocessError(presented);
      if (presented.expired) session.revalidate();
      if (presented.refreshState) {
        void detail.refetch();
        void processing.refetch();
      }
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setReprocessing(false);
    }
  };

  const data = state?.document ?? detail.data;
  const canReprocess = writesEnabled && canManage && Boolean(state && data?.uiStatus === "failed" && state.reprocess.enabled && state.reprocess.stateEligible);
  const hasInlineRetry = Boolean(reprocessError && !reprocessError.expired && !reprocessError.refreshState);
  return createPortal(<Modal open title="Chi tiết tài liệu" onClose={onClose} size="large">
    {detail.isError ? <ReadError error={detail.error} onRetry={() => void detail.refetch()} /> : processing.isError ? <ReadError error={processing.error} onRetry={() => void processing.refetch()} /> : !data ? <p role="status">Đang tải chi tiết…</p> : <div className="document-detail live-detail">
      <div className="detail-title-row"><div><h3>{data.fileName}</h3><p>{formatBytes(data.byteSize)} · Phiên bản {data.documentVersion}</p></div><StatusBadge status={data.uiStatus} /></div>
       <dl className="live-metrics">{data.pageCount !== null && <div><dt>Số trang</dt><dd>{data.pageCount}</dd></div>}<div><dt>Tải lên</dt><dd>{formatInstant(data.createdAt)}</dd></div><div><dt>Hoàn tất</dt><dd>{formatInstant(data.finishedAt)}</dd></div></dl>
      {data.error && <p className="live-notice" role="alert">{data.error.message}</p>}
      <CourseOriginal key={`${data.documentVersion}`} scope={scope} reference={reference} fileName={data.fileName} byteSize={data.byteSize} />
      <section className="detail-section"><h4>Tiến trình xử lý</h4>
        {processing.isPending ? <p role="status">Đang tải trạng thái xử lý…</p> : <>
          <p>
            {data.uiStatus === "completed"
              ? "Tài liệu đã xử lý xong và sẵn sàng để tra cứu."
              : data.uiStatus === "failed"
                ? "Quá trình xử lý gặp sự cố. Bạn có thể kiểm tra thông báo lỗi bên trên hoặc thử xử lý lại."
                : data.uiStatus === "processing"
                  ? "Hệ thống đang trích xuất nội dung tài liệu. Trạng thái sẽ tự động cập nhật."
                  : "Tài liệu đang chờ hệ thống tiếp nhận xử lý. Nếu trạng thái này kéo dài, bộ xử lý tài liệu có thể đang tạm bận hoặc chưa sẵn sàng."}
          </p>
          <p>{state?.pollAfterSeconds && isProcessing(data.uiStatus) ? visible ? "Tự động cập nhật sau mỗi 5 giây." : "Tạm dừng cập nhật khi trang bị ẩn." : "Đã dừng tự động cập nhật."}</p>
           {state?.attempt ? <p className="muted-copy">Hệ thống đang theo dõi tiến trình xử lý tài liệu. Trạng thái sẽ tự động được cập nhật khi có kết quả mới.</p> : <p>Chưa có thông tin xử lý.</p>}
          {state?.attempt?.leaseExpired && <p className="live-notice">Tiến trình xử lý đã ngừng phản hồi.</p>}
          {state?.dispatch?.error && <p className="live-notice">{state.dispatch.error.message}</p>}
          {reprocessNotice && <p className="live-upload-success" role="status">{reprocessNotice}</p>}
          {reprocessError && (
            <div className="live-notice live-error-banner" role="alert">
              <p>{reprocessError.message}</p>
              {!reprocessError.expired && !reprocessError.refreshState && (
                <RetryAction retryAt={reprocessError.retryAt} onRetry={executeReprocess}>
                  Thử lại xử lý
                </RetryAction>
              )}
            </div>
          )}
          {writesEnabled && canManage && data.uiStatus === "failed" && state && !canReprocess && (
            <p className="muted-copy">
              {state.reprocess.reasonCode === "FEATURE_DISABLED" || !state.reprocess.enabled
                ? "Tính năng xử lý lại hiện chưa được bật trên máy chủ."
                : "Tài liệu này không thể xử lý lại; hãy tải lên bản PDF mới."}
            </p>
          )}
        </>}
        <div className="live-detail-actions">
          <Button icon="refresh" disabled={detail.isFetching || processing.isFetching || reprocessing} onClick={() => { void detail.refetch(); void processing.refetch(); }}>Làm mới trạng thái</Button>
          {canReprocess && !hasInlineRetry && (
            <Button variant="primary" icon="refresh" disabled={reprocessing || Boolean(reprocessError?.retryAt && reprocessError.retryAt > Date.now())} onClick={() => void executeReprocess()}>
              {reprocessing ? "Đang gửi yêu cầu xử lý lại…" : "Xử lý lại"}
            </Button>
          )}
        </div>
      </section>
      <section className="detail-section"><h4>Nội dung trích xuất</h4>{data.extractedText !== null ? <p className="extracted-preview">{data.extractedText}</p> : <p className="muted-copy">Chưa có nội dung trích xuất.</p>}</section>
      {documentVersionsEnabled() && (
        <Suspense fallback={<p role="status">Đang tải lịch sử phiên bản…</p>}>
          <DocumentVersionsSection
            key={`${scope.tenantId}/${reference.courseId}/${reference.id}`}
            scope={{ userId: scope.userId, tenantId: scope.tenantId, courseId: reference.courseId, documentId: reference.id }}
            canManage={canManage}
            onAcceptedMutation={() => {
              void detail.refetch();
              void processing.refetch();
              void client.invalidateQueries({
                predicate: q => q.queryKey[0] === "workspace" && q.queryKey[1] === scope.userId && q.queryKey[2] === scope.tenantId && ["documents", "dashboard"].includes(String(q.queryKey[4])),
              });
            }}
          />
        </Suspense>
      )}
      {courseDocumentDeletionEnabled() && canManage && (
        <DeleteDocumentSection scope={scope} reference={reference} fileName={data.fileName}
          onAccepted={invalidateWorkspace} onDeleted={() => { invalidateWorkspace(); onClose(); }} />
      )}
    </div>}
  </Modal>, document.body);
}
