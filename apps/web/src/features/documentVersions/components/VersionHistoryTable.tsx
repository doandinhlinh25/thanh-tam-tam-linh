import { useEffect, useRef } from "react";
import { Button } from "../../../shared/ui/Primitives";
import { formatBytes, formatInstant } from "../../workspace/model/readQueries";
import type { DocumentVersion, DocumentVersionPage } from "../api/documentVersionsApi.types";

const STATE_META: Record<DocumentVersion["state"], { label: string; className: string }> = {
  CURRENT: { label: "Hiện tại", className: "doc-versions-badge doc-versions-badge--current" },
  RETAINED: { label: "Đang lưu giữ", className: "doc-versions-badge doc-versions-badge--retained" },
  PURGING: { label: "Đang dọn dẹp", className: "doc-versions-badge doc-versions-badge--purging" },
  PURGED: { label: "Đã xóa vĩnh viễn", className: "doc-versions-badge doc-versions-badge--purged" },
};

export const PROCESSING_LABELS: Record<string, string> = {
  QUEUED: "Chờ xử lý",
  PROCESSING: "Đang xử lý",
  COMPLETED: "Hoàn tất",
  FAILED: "Thất bại",
};

export interface PendingConfirmation {
  kind: "restore" | "purge";
  version: DocumentVersion;
}

interface VersionHistoryTableProps {
  pageData: DocumentVersionPage;
  canManage: boolean;
  mutationsBusy: boolean;
  selectedVersion: number | null;
  confirmation: PendingConfirmation | null;
  onSelectVersion: (version: number) => void;
  onRequestRestore: (version: DocumentVersion) => void;
  onRequestPurge: (version: DocumentVersion) => void;
  onConfirmAction: () => void;
  onCancelConfirm: () => void;
  onPageChange: (page: number) => void;
}

export function VersionHistoryTable({
  pageData,
  canManage,
  mutationsBusy,
  selectedVersion,
  confirmation,
  onSelectVersion,
  onRequestRestore,
  onRequestPurge,
  onConfirmAction,
  onCancelConfirm,
  onPageChange,
}: VersionHistoryTableProps) {
  const confirmBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (confirmation) {
      confirmBoxRef.current?.focus();
    }
  }, [confirmation]);

  if (pageData.items.length === 0) {
    return (
      <div className="doc-versions-actions">
        <p className="muted-copy">Chưa có bản ghi lịch sử phiên bản nào trong trang này.</p>
        {pageData.page > 1 && (
          <Button type="button" onClick={() => onPageChange(1)}>
            Về trang đầu
          </Button>
        )}
      </div>
    );
  }

  return (
    <>
      {confirmation && (
        <div
          ref={confirmBoxRef}
          tabIndex={-1}
          className={`doc-versions-confirm-box ${confirmation.kind === "purge" ? "doc-versions-confirm-box--danger" : ""}`}
          role="region"
          aria-label={confirmation.kind === "restore" ? "Xác nhận khôi phục phiên bản" : "Xác nhận xóa vĩnh viễn phiên bản"}
        >
          {confirmation.kind === "restore" ? (
            <>
              <strong>Khôi phục từ phiên bản v{confirmation.version.documentVersion}?</strong>
              <p>
                Thao tác này sẽ sao chép tệp PDF đã kiểm tra toàn vẹn của <strong>v{confirmation.version.documentVersion}</strong> để tạo một{" "}
                <strong>phiên bản mới (lớn hơn v{pageData.currentVersion})</strong> và đưa vào hàng đợi xử lý mới. Phiên bản hiện tại sẽ không bị lùi số.
              </p>
            </>
          ) : (
            <>
              <strong>Xóa vĩnh viễn phiên bản v{confirmation.version.documentVersion}?</strong>
              <p>
                Hành động này <strong>không thể hoàn tác</strong>: tệp PDF lưu trữ và toàn bộ vector của phiên bản{" "}
                <strong>v{confirmation.version.documentVersion}</strong> sẽ bị xóa vĩnh viễn và chỉ giữ lại bản ghi tombstone.
              </p>
            </>
          )}
          <div className="doc-versions-actions">
            <Button type="button" variant="primary" disabled={mutationsBusy} onClick={onConfirmAction}>
              {mutationsBusy
                ? "Đang thực hiện…"
                : confirmation.kind === "restore"
                  ? `Xác nhận khôi phục v${confirmation.version.documentVersion}`
                  : `Xác nhận xóa vĩnh viễn v${confirmation.version.documentVersion}`}
            </Button>
            <Button type="button" variant="ghost" disabled={mutationsBusy} onClick={onCancelConfirm}>
              Hủy
            </Button>
          </div>
        </div>
      )}

      <div className="doc-versions-table-wrap" role="region" aria-label="Bảng lịch sử phiên bản tài liệu" tabIndex={0}>
        <table className="data-table">
          <thead>
            <tr>
              <th>Phiên bản</th>
              <th>Tệp</th>
              <th>Trạng thái</th>
              <th>Xử lý</th>
              <th>Thời gian</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {pageData.items.map((item) => {
              const badge = STATE_META[item.state];
              const canRestore = canManage && !item.current && item.restorable;
              const canPurge = canManage && !item.current && item.state !== "PURGED";
              return (
                <tr key={item.documentVersion}>
                  <td>
                    <strong>v{item.documentVersion}</strong>
                    {item.restoredFrom !== null && (
                      <div className="muted-copy">Khôi phục từ v{item.restoredFrom}</div>
                    )}
                  </td>
                  <td>
                    <div>{item.fileName ?? "—"}</div>
                    <div className="muted-copy">
                      {item.byteSize !== null ? formatBytes(item.byteSize) : "—"}
                    </div>
                  </td>
                  <td>
                    <span className={badge.className}>{badge.label}</span>
                  </td>
                  <td>{item.status ? PROCESSING_LABELS[item.status] ?? item.status : "—"}</td>
                  <td>{formatInstant(item.createdAt)}</td>
                  <td>
                    <div className="doc-versions-actions">
                      <Button
                        type="button"
                        variant="ghost"
                        aria-label={`Chi tiết phiên bản v${item.documentVersion}`}
                        aria-pressed={selectedVersion === item.documentVersion}
                        onClick={() => onSelectVersion(item.documentVersion)}
                      >
                        Chi tiết
                      </Button>
                      {canRestore && (
                        <Button
                          type="button"
                          variant="ghost"
                          aria-label={`Khôi phục phiên bản v${item.documentVersion}`}
                          disabled={mutationsBusy}
                          onClick={() => onRequestRestore(item)}
                        >
                          Khôi phục
                        </Button>
                      )}
                      {canPurge && (
                        <Button
                          type="button"
                          variant="ghost"
                          aria-label={`Xóa vĩnh viễn phiên bản v${item.documentVersion}`}
                          disabled={mutationsBusy}
                          onClick={() => onRequestPurge(item)}
                        >
                          Xóa vĩnh viễn
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {pageData.totalPages > 1 && (
        <div className="pagination">
          <span>
            {pageData.total} phiên bản · Trang {pageData.page} / {pageData.totalPages}
          </span>
          <div className="pagination-controls">
            <Button
              type="button"
              disabled={pageData.page <= 1}
              onClick={() => onPageChange(pageData.page - 1)}
            >
              Trước
            </Button>
            <Button
              type="button"
              disabled={pageData.page >= pageData.totalPages || pageData.page >= 10000}
              onClick={() => onPageChange(pageData.page + 1)}
            >
              Sau
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
