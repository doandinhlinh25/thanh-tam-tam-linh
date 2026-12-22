import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../../../shared/ui/Icon";
import type { NotificationType } from "../api/notificationsApi.types";
import {
  useNotificationsInbox,
  type NotificationFilter,
} from "../model/useNotificationsInbox";

function formatNotificationTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

const TYPE_META: Record<
  NotificationType,
  { label: string; toneClass: string }
> = {
  "document.completed": {
    label: "Tài liệu hoàn tất",
    toneClass: "notif-type--success",
  },
  "document.deleted": {
    label: "Đã xóa tài liệu",
    toneClass: "notif-type--info",
  },
  "document.failed": {
    label: "Tài liệu thất bại",
    toneClass: "notif-type--danger",
  },
  "tenant.invitation": {
    label: "Lời mời tổ chức",
    toneClass: "notif-type--info",
  },
};

export interface NotificationsInboxPanelProps {
  userId: string;
  enabled: boolean;
  /** Compact mode inside slide-over drawer vs full standalone page. */
  variant?: "drawer" | "page";
}

export function NotificationsInboxPanel({
  userId,
  enabled,
  variant = "page",
}: NotificationsInboxPanelProps) {
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const allTabId = useId();
  const unreadTabId = useId();
  const panelId = useId();
  const {
    items,
    hasNextCursor,
    listQuery,
    listError,
    actionNotice,
    dismissActionNotice,
    pendingIds,
    expandedId,
    detailLoadingId,
    refresh,
    inspectDetail,
    toggleRead,
  } = useNotificationsInbox(userId, filter, enabled);

  const isBusy = listQuery.isFetching;

  return (
    <div className={`notif-panel notif-panel--${variant}`}>
      <div className="notif-toolbar">
        <div
          className="notif-tabs"
          role="tablist"
          aria-label="Lọc thông báo"
          onKeyDown={(event) => {
            if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
              event.preventDefault();
              setFilter((prev) => (prev === "all" ? "unread" : "all"));
            }
          }}
        >
          <button
            id={allTabId}
            type="button"
            role="tab"
            aria-selected={filter === "all"}
            aria-controls={panelId}
            className={`notif-tab ${filter === "all" ? "notif-tab--active" : ""}`}
            onClick={() => setFilter("all")}
          >
            Tất cả
          </button>
          <button
            id={unreadTabId}
            type="button"
            role="tab"
            aria-selected={filter === "unread"}
            aria-controls={panelId}
            className={`notif-tab ${filter === "unread" ? "notif-tab--active" : ""}`}
            onClick={() => setFilter("unread")}
          >
            Chưa đọc
          </button>
        </div>

        <button
          type="button"
          className="button button-secondary notif-refresh-btn"
          onClick={refresh}
          disabled={isBusy}
          aria-label="Làm mới thông báo"
        >
          <Icon name="refresh" size={14} />
          <span>Làm mới</span>
        </button>
      </div>

      {actionNotice && (
        <div
          className={`notif-banner ${actionNotice.category === "not-found" ? "notif-banner--muted" : "notif-banner--error"}`}
          role="alert"
        >
          <span>{actionNotice.message}</span>
          {actionNotice.category === "session-invalid" ? (
            <Link className="notif-banner-link" to="/login">
              Đăng nhập lại
            </Link>
          ) : (
            <button
              type="button"
              className="notif-banner-dismiss"
              onClick={dismissActionNotice}
              aria-label="Đóng thông báo lỗi"
            >
              <Icon name="close" size={14} />
            </button>
          )}
        </div>
      )}

      <div
        id={panelId}
        role="tabpanel"
        aria-labelledby={filter === "all" ? allTabId : unreadTabId}
      >
      {listQuery.isPending ? (
        <p className="notif-status" role="status">
          Đang tải thông báo…
        </p>
      ) : listError ? (
        <div
          className={`notif-error-box ${listError.category === "feature-disabled" ? "notif-error-box--muted" : ""}`}
          role={listError.category === "feature-disabled" ? "status" : "alert"}
        >
          <p>{listError.message}</p>
          {listError.category === "session-invalid" ? (
            <Link className="button button-primary" to="/login">
              Đăng nhập lại
            </Link>
          ) : listError.canRetry ? (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => void listQuery.refetch()}
              disabled={isBusy}
            >
              Thử lại
            </button>
          ) : null}
        </div>
      ) : items.length === 0 ? (
        <div className="notif-empty" role="status">
          {hasNextCursor ? (
            <>
              <p className="notif-empty-title">
                Không có thông báo hiển thị ở trang này
              </p>
              <p className="notif-empty-desc">
                Một số mục ở trang này có thể không còn quyền truy cập. Bạn có thể
                tải trang tiếp theo để kiểm tra thêm.
              </p>
            </>
          ) : (
            <>
              <p className="notif-empty-title">
                {filter === "unread"
                  ? "Không có thông báo chưa đọc"
                  : "Chưa có thông báo nào"}
              </p>
              <p className="notif-empty-desc">
                Cảnh báo xử lý tài liệu và lời mời tổ chức sẽ hiển thị tại đây.
              </p>
            </>
          )}
        </div>
      ) : (
        <ul className="notif-list" aria-label="Danh sách thông báo">
          {items.map((item) => {
            const meta = TYPE_META[item.type];
            const isExpanded = expandedId === item.id;
            const isToggling = pendingIds.has(item.id);
            const isDetailLoading = detailLoadingId === item.id;

            return (
              <li
                key={item.id}
                className={`notif-item ${item.read ? "notif-item--read" : "notif-item--unread"}`}
              >
                <div className="notif-item-header">
                  <span className={`notif-type-badge ${meta.toneClass}`}>
                    {meta.label}
                  </span>
                  <span className="notif-item-state">
                    {item.read ? "Đã đọc" : "Chưa đọc"}
                  </span>
                </div>

                <p className="notif-item-message">{item.message}</p>

                <div className="notif-item-meta">
                  <time dateTime={item.occurredAt}>
                    {formatNotificationTime(item.occurredAt)}
                  </time>
                  {item.read && item.readAt && (
                    <span>· Đọc lúc {formatNotificationTime(item.readAt)}</span>
                  )}
                </div>

                <div className="notif-item-actions">
                  <button
                    type="button"
                    className="notif-action-btn"
                    onClick={() => void inspectDetail(item.id)}
                    aria-expanded={isExpanded}
                  >
                    {isExpanded ? "Ẩn chi tiết" : "Chi tiết"}
                  </button>
                  <button
                    type="button"
                    className="notif-action-btn notif-action-btn--primary"
                    onClick={() => void toggleRead(item)}
                    disabled={isToggling}
                  >
                    {isToggling
                      ? "Đang cập nhật…"
                      : item.read
                        ? "Đánh dấu chưa đọc"
                        : "Đánh dấu đã đọc"}
                  </button>
                </div>

                {isExpanded && (
                  <div className="notif-detail">
                    {isDetailLoading ? (
                      <p className="notif-detail-loading" role="status">
                        Đang tải chi tiết…
                      </p>
                    ) : (
                      <dl className="notif-detail-grid">
                        <dt>Loại</dt>
                        <dd>{item.type}</dd>
                        <dt>Mã tài nguyên</dt>
                        <dd className="notif-mono">{item.resourceId}</dd>
                        <dt>Mã tổ chức</dt>
                        <dd className="notif-mono">{item.tenantId}</dd>
                        {item.courseId && (
                          <>
                            <dt>Mã môn học</dt>
                            <dd className="notif-mono">{item.courseId}</dd>
                          </>
                        )}
                        <dt>Thời điểm phát sinh</dt>
                        <dd>{formatNotificationTime(item.occurredAt)}</dd>
                        <dt>Trạng thái đọc</dt>
                        <dd>
                          {item.read
                            ? `Đã đọc${item.readAt ? ` (${formatNotificationTime(item.readAt)})` : ""}`
                            : "Chưa đọc"}
                        </dd>
                      </dl>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {hasNextCursor && !listError && (
        <div className="notif-pagination">
          <button
            type="button"
            className="button button-secondary"
            onClick={() => void listQuery.fetchNextPage()}
            disabled={listQuery.isFetchingNextPage}
          >
            {listQuery.isFetchingNextPage ? "Đang tải thêm…" : "Tải thêm"}
          </button>
        </div>
      )}
      </div>
    </div>
  );
}
