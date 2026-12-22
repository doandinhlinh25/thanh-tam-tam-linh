import { Button } from "../../../shared/ui/Primitives";
import { formatBytes, formatInstant } from "../../workspace/model/readQueries";
import type { DocumentVersion } from "../api/documentVersionsApi.types";
import type { VersionErrorPresentation } from "../model/validation";
import { PROCESSING_LABELS } from "./VersionHistoryTable";
import { VersionErrorBanner } from "./VersionErrorBanner";

interface VersionDetailPanelProps {
  versionNumber: number;
  detail: DocumentVersion | undefined;
  isPending: boolean;
  isFetching: boolean;
  error: VersionErrorPresentation | null;
  onRefresh: () => void;
  onClose: () => void;
}

const STATE_LABELS: Record<DocumentVersion["state"], string> = {
  CURRENT: "Hiện tại",
  RETAINED: "Đang lưu giữ",
  PURGING: "Đang dọn dẹp",
  PURGED: "Đã xóa vĩnh viễn",
};

export function VersionDetailPanel({
  versionNumber,
  detail,
  isPending,
  isFetching,
  error,
  onRefresh,
  onClose,
}: VersionDetailPanelProps) {
  return (
    <section className="doc-versions-detail-card" aria-label={`Chi tiết phiên bản v${versionNumber}`}>
      <div className="doc-versions-header">
        <h5>Chi tiết phiên bản v{versionNumber}</h5>
        <div className="doc-versions-actions">
          <Button type="button" variant="ghost" disabled={isFetching} onClick={onRefresh}>
            Làm mới
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Đóng chi tiết
          </Button>
        </div>
      </div>

      {error ? (
        <VersionErrorBanner error={error} onRetry={onRefresh} />
      ) : isPending || !detail ? (
        <p role="status">Đang tải thông tin phiên bản v{versionNumber}…</p>
      ) : (
        <>
          {detail.state === "PURGED" && (
            <p className="live-notice" role="status">
              Phiên bản v{detail.documentVersion} đã bị xóa vĩnh viễn (tombstone). Tệp nguồn và vector đã được dọn dẹp nên không thể khôi phục.
            </p>
          )}
          {detail.state === "PURGING" && (
            <p className="live-notice" role="status">
              Phiên bản v{detail.documentVersion} đang được dọn dẹp tệp nguồn và vector. Hệ thống sẽ tự động cập nhật khi hoàn tất.
            </p>
          )}
          <dl className="live-metrics">
            <div>
              <dt>Trạng thái lưu giữ</dt>
              <dd>{STATE_LABELS[detail.state]}</dd>
            </div>
            <div>
              <dt>Tên tệp</dt>
              <dd>{detail.fileName ?? "Không có dữ liệu"}</dd>
            </div>
            <div>
              <dt>Kích thước</dt>
              <dd>{detail.byteSize !== null ? formatBytes(detail.byteSize) : "Không có dữ liệu"}</dd>
            </div>
            <div>
              <dt>Trạng thái xử lý</dt>
              <dd>{detail.status ? PROCESSING_LABELS[detail.status] ?? detail.status : "Chưa có dữ liệu"}</dd>
            </div>
            <div>
              <dt>Số trang / Chunks</dt>
              <dd>
                {detail.pageCount ?? "—"} trang / {detail.chunkCount ?? "—"} chunks
              </dd>
            </div>
            <div>
              <dt>Khôi phục từ</dt>
              <dd>{detail.restoredFrom !== null ? `v${detail.restoredFrom}` : "Không"}</dd>
            </div>
            <div>
              <dt>Tạo lúc</dt>
              <dd>{formatInstant(detail.createdAt)}</dd>
            </div>
            <div>
              <dt>Lưu trữ lúc</dt>
              <dd>{formatInstant(detail.archivedAt)}</dd>
            </div>
            <div>
              <dt>Hoàn tất xử lý</dt>
              <dd>{formatInstant(detail.finishedAt)}</dd>
            </div>
            <div>
              <dt>Đang chờ dọn dẹp</dt>
              <dd>{detail.cleanupPending ? "Có" : "Không"}</dd>
            </div>
          </dl>
        </>
      )}
    </section>
  );
}
