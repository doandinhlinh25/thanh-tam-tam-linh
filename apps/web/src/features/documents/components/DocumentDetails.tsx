import { lazy, Suspense, useEffect } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Modal, StatusBadge } from "../../../shared/ui/Primitives";
import { workspaceApi } from "../../workspace/api/workspaceApi";
import type { DocumentReference, ProcessingState, Scope } from "../../workspace/api/workspaceApi.types";
import { documentVersionsEnabled } from "../../workspace/config/workspaceConfig";
import { ReadError } from "../../workspace/components/ReadError";
import { formatBytes, formatInstant, isProcessing, readOptions, usePageVisible, workspaceKey } from "../../workspace/model/readQueries";

const DocumentVersionsSection = lazy(() => import("../../documentVersions/components/DocumentVersionsSection"));

export function DocumentDetails({ scope, reference, canManage = false, onClose }: { scope: Scope; reference: DocumentReference; canManage?: boolean; onClose: () => void }) {
  const client = useQueryClient(), visible = usePageVisible();
  const detail = useQuery({ ...readOptions, queryKey: workspaceKey(scope, "document", reference), queryFn: ({ signal }) => workspaceApi.detail(scope, reference, signal) });
  const processing = useQuery<ProcessingState>({ ...readOptions, queryKey: workspaceKey(scope, "processing", reference), enabled: query => detail.isSuccess && visible && query.state.status !== "error",
    queryFn: ({ signal }) => workspaceApi.processing(scope, reference, signal),
    refetchInterval: q => visible && q.state.status === "success" && q.state.data?.pollAfterSeconds && isProcessing(q.state.data.document.uiStatus) ? q.state.data.pollAfterSeconds * 1000 : false,
    refetchIntervalInBackground: false,
  });
  const state = processing.data;
  useEffect(() => {
    if (!state || isProcessing(state.document.uiStatus)) return;
    void client.invalidateQueries({ predicate: q => q.queryKey[0] === "workspace" && q.queryKey[1] === scope.userId && q.queryKey[2] === scope.tenantId && ["documents", "dashboard"].includes(String(q.queryKey[4])) });
  }, [state?.document.uiStatus, client, scope.userId, scope.tenantId]);
  const data = state?.document ?? detail.data;
  return createPortal(<Modal open title="Chi tiết tài liệu" onClose={onClose} size="large">
    {detail.isError ? <ReadError error={detail.error} onRetry={() => void detail.refetch()} /> : processing.isError ? <ReadError error={processing.error} onRetry={() => void processing.refetch()} /> : !data ? <p role="status">Đang tải chi tiết…</p> : <div className="document-detail live-detail">
      <div className="detail-title-row"><div><h3>{data.fileName}</h3><p>{formatBytes(data.byteSize)} · Phiên bản {data.documentVersion}</p></div><StatusBadge status={data.uiStatus} /></div>
      <dl className="live-metrics"><div><dt>Số trang</dt><dd>{data.pageCount ?? "Chưa có dữ liệu"}</dd></div><div><dt>Chunks</dt><dd>{data.chunkCount ?? "Chưa có dữ liệu"}</dd></div><div><dt>Tải lên</dt><dd>{formatInstant(data.createdAt)}</dd></div><div><dt>Hoàn tất</dt><dd>{formatInstant(data.finishedAt)}</dd></div><div><dt>Trạng thái máy chủ</dt><dd>{data.rawStatus ?? "Chưa có dữ liệu"}</dd></div></dl>
      {data.error && <p className="live-notice" role="alert">{data.error.message}</p>}
      <section className="detail-section"><h4>Tiến trình xử lý</h4>
        {processing.isPending ? <p role="status">Đang tải trạng thái xử lý…</p> : <>
          <p>Chưa có dữ liệu phần trăm tiến độ.</p>
          <p>{state?.pollAfterSeconds && isProcessing(data.uiStatus) ? visible ? "Tự động cập nhật sau mỗi 5 giây." : "Tạm dừng cập nhật khi trang bị ẩn." : "Đã dừng tự động cập nhật."}</p>
          {state?.attempt ? <dl className="live-metrics"><div><dt>Lần xử lý</dt><dd>{state.attempt.attemptId}</dd></div><div><dt>Trạng thái lần xử lý</dt><dd>{state.attempt.status}</dd></div><div><dt>Giai đoạn</dt><dd>{state.attempt.stage ?? "Chưa có dữ liệu"}</dd></div></dl> : <p>Chưa có thông tin lần xử lý.</p>}
          {state?.attempt?.leaseExpired && <p className="live-notice">Tiến trình xử lý đã ngừng phản hồi.</p>}
          {state?.dispatch?.error && <p className="live-notice">{state.dispatch.error.message}</p>}
        </>}
        <Button icon="refresh" disabled={detail.isFetching || processing.isFetching} onClick={() => void processing.refetch()}>Làm mới trạng thái</Button>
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
    </div>}
  </Modal>, document.body);
}
