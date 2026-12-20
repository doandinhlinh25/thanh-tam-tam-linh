import { useEffect, useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "../../../shared/ui/Primitives";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import { RetryAction } from "../../auth/components/RetryAction";
import { workspaceApi } from "../../workspace/api/workspaceApi";
import type { TenantSummary } from "../../workspace/api/workspaceApi.types";
import { storageQuotaEnabled } from "../../workspace/config/workspaceConfig";
import { formatInstant, readOptions } from "../../workspace/model/readQueries";
import { canViewStorageQuota, formatStorageBytes, getStorageMetrics } from "../model/storageFormatting";
import { describeStorageReadError } from "../model/storageQuotaErrors";

export interface StorageQuotaCardProps {
  userId: string;
  tenantId: string;
  tenantRole: TenantSummary["role"] | undefined;
  variant?: "full" | "compact";
}

export const storageUsageQueryKey = (userId: string, tenantId: string) =>
  ["workspace", userId, tenantId, "storage"] as const;

export function StorageQuotaCard({ userId, tenantId, tenantRole, variant = "full" }: StorageQuotaCardProps) {
  if (!storageQuotaEnabled() || !canViewStorageQuota(tenantRole)) return null;
  return <StorageQuotaCardBody userId={userId} tenantId={tenantId} variant={variant} />;
}

function StorageQuotaCardBody({ userId, tenantId, variant }: { userId: string; tenantId: string; variant: "full" | "compact" }) {
  const { session } = useAuthSession();
  const headingId = useId();
  const query = useQuery({
    ...readOptions,
    queryKey: storageUsageQueryKey(userId, tenantId),
    queryFn: ({ signal }) => workspaceApi.storageUsage(tenantId, signal),
  });

  const errorInfo = query.isError ? describeStorageReadError(query.error) : null;
  const expired = errorInfo?.kind === "expired";

  useEffect(() => {
    if (expired) session.revalidate();
  }, [expired, session]);

  const data = query.data;
  const metrics = data ? getStorageMetrics(data) : null;

  return (
    <section
      className={`panel storage-quota-card storage-quota-card--${variant}${metrics ? ` storage-quota-card--${metrics.tone}` : ""}`}
      aria-labelledby={headingId}
    >
      <div className="storage-quota-header">
        <div>
          <p id={headingId} className="storage-quota-title">Dung lượng lưu trữ tổ chức</p>
          {variant === "full" && (
            <p className="muted-copy storage-quota-subtitle">
              Tổng dung lượng tệp gốc đã tải lên của khóa học và thư viện cá nhân.
            </p>
          )}
        </div>
        <Button
          variant="ghost"
          icon="refresh"
          disabled={query.isFetching || query.isError}
          onClick={() => void query.refetch()}
        >
          Làm mới
        </Button>
      </div>

      {errorInfo ? (
        errorInfo.kind === "feature-disabled" ? (
          <p className="muted-copy" role="status">{errorInfo.message}</p>
        ) : (
          <div className="storage-quota-error">
            <p role="alert">{errorInfo.message}</p>
            {errorInfo.retryable && (
              <RetryAction retryAt={errorInfo.retryAt} onRetry={async () => { await query.refetch(); }}>
                Thử lại
              </RetryAction>
            )}
          </div>
        )
      ) : !data || !metrics ? (
        <p className="muted-copy" role="status">Đang tải thông tin dung lượng lưu trữ…</p>
      ) : (
        <>
          <div className="storage-quota-summary">
            <strong className="storage-quota-headline">
              {formatStorageBytes(data.allocatedBytes)} / {formatStorageBytes(data.limitBytes)}
            </strong>
            <span className={`storage-quota-badge storage-quota-badge--${metrics.tone}`}>
              {data.overQuota ? `${metrics.percentDisplay}% · Vượt hạn mức` : metrics.isFull ? "100% · Đã đầy" : `${metrics.percentDisplay}%`}
            </span>
          </div>

          <div
            className="storage-quota-track"
            role="progressbar"
            aria-label="Mức sử dụng dung lượng lưu trữ"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={metrics.percentBar}
            aria-valuetext={`${formatStorageBytes(data.allocatedBytes)} trên ${formatStorageBytes(data.limitBytes)} (${metrics.percentDisplay}%)`}
          >
            <div className={`storage-quota-fill storage-quota-fill--${metrics.tone}`} style={{ width: `${metrics.percentBar}%` }} />
          </div>

          {data.overQuota ? (
            <p className="storage-quota-callout storage-quota-callout--critical" role="alert">
              Tổ chức đang vượt hạn mức dung lượng. Tệp hiện có vẫn đọc và xóa được, nhưng lượt tải lên mới sẽ bị chặn.
            </p>
          ) : metrics.isFull ? (
            <p className="storage-quota-callout storage-quota-callout--critical" role="alert">
              Tổ chức đã dùng hết hạn mức dung lượng. Lượt tải lên mới sẽ bị chặn cho đến khi giải phóng dung lượng.
            </p>
          ) : metrics.tone === "warning" ? (
            <p className="storage-quota-callout storage-quota-callout--warning" role="status">
              Dung lượng lưu trữ sắp đầy. Hãy dọn bớt tài liệu không cần thiết trước khi tải lên thêm.
            </p>
          ) : null}

          <dl className="storage-quota-metrics">
            <div>
              <dt>Đã dùng</dt>
              <dd>{formatStorageBytes(data.usedBytes)}</dd>
            </div>
            <div>
              <dt>Đang giữ chỗ</dt>
              <dd>{formatStorageBytes(data.reservedBytes)}</dd>
            </div>
            <div>
              <dt>Còn lại</dt>
              <dd>{formatStorageBytes(data.remainingBytes)}</dd>
            </div>
            <div>
              <dt>Số tệp</dt>
              <dd>{data.fileCount}</dd>
            </div>
          </dl>

          <p className="muted-copy storage-quota-footnote">
            Phạm vi tính: chỉ tệp gốc tải lên (khóa học &amp; cá nhân) · Cập nhật lúc {formatInstant(data.asOf)}
          </p>
        </>
      )}
    </section>
  );
}
