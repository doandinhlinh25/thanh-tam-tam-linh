import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { formatInstant, readOptions } from "../../workspace/model/readQueries";
import { activityAuditApi } from "../api/activityAuditApi";
import type { ActivityAction } from "../api/activityAuditApi.types";
import { ACTION_LABELS } from "../model/filters";
import { ActivityError } from "./ActivityError";

interface ActivityDetailDialogProps {
  userId: string;
  tenantId: string;
  eventId: string;
  onClose: () => void;
}

export function ActivityDetailDialog({ userId, tenantId, eventId, onClose }: ActivityDetailDialogProps) {
  const drawerRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const query = useQuery({
    ...readOptions,
    queryKey: ["workspace", userId, tenantId, "activity-detail", eventId] as const,
    queryFn: ({ signal }) => activityAuditApi.detail(tenantId, eventId, signal),
  });

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key !== "Tab" || !drawerRef.current) return;
      const focusables = drawerRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const data = query.data;
  const legacyNote = data?.version === 1 ? "Không ghi nhận (bản ghi cũ v1)" : "—";

  return (
    <div className="activity-drawer-backdrop" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        ref={drawerRef}
        className="activity-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="activity-detail-title"
      >
        <div className="activity-drawer-header">
          <h2 id="activity-detail-title">Chi tiết sự kiện</h2>
          <button ref={closeRef} type="button" className="button button-ghost" onClick={onClose}>Đóng</button>
        </div>

        <div className="activity-drawer-body">
          {query.isError ? (
            <ActivityError error={query.error} context="detail" onRetry={() => void query.refetch()} />
          ) : query.isPending || !data ? (
            <p role="status">Đang tải chi tiết sự kiện…</p>
          ) : (
            <dl className="live-metrics activity-detail-list">
              <div><dt>Event ID</dt><dd><code>{data.id}</code></dd></div>
              <div><dt>Thời điểm (createdAt)</dt><dd>{formatInstant(data.createdAt)} (<code>{data.createdAt}</code>)</dd></div>
              <div>
                <dt>Hành động (action)</dt>
                <dd>
                  <code>{data.action}</code>
                  {ACTION_LABELS[data.action as ActivityAction] ? ` — ${ACTION_LABELS[data.action as ActivityAction]}` : ""}
                </dd>
              </div>
              <div><dt>Kết quả (outcome)</dt><dd>{data.outcome}</dd></div>
              <div><dt>Nguồn & Phiên bản</dt><dd>{data.source} · v{data.version}</dd></div>
              <div><dt>Tenant ID</dt><dd><code>{data.tenantId}</code></dd></div>
              <div><dt>Actor ID (userId)</dt><dd><code>{data.userId}</code></dd></div>
              <div><dt>Target User ID</dt><dd>{data.targetUserId ? <code>{data.targetUserId}</code> : legacyNote}</dd></div>
              <div><dt>Course ID</dt><dd>{data.courseId ? <code>{data.courseId}</code> : legacyNote}</dd></div>
              <div><dt>Loại tài nguyên</dt><dd>{data.resourceType ?? legacyNote}</dd></div>
              <div><dt>Resource ID</dt><dd>{data.resourceId ? <code>{data.resourceId}</code> : legacyNote}</dd></div>
            </dl>
          )}
        </div>
      </div>
    </div>
  );
}
