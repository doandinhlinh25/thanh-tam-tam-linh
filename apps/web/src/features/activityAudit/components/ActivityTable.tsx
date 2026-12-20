import { Button, EmptyState, Pagination, SectionCard } from "../../../shared/ui/Primitives";
import { formatInstant } from "../../workspace/model/readQueries";
import type { ActivityAction, ActivityEvent } from "../api/activityAuditApi.types";
import { ACTION_LABELS } from "../model/filters";

const formatNumber = (n: number) => n.toLocaleString("vi-VN");

interface ActivityTableProps {
  items: ActivityEvent[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  onSelectEvent: (eventId: string, trigger: HTMLButtonElement) => void;
}

export function ActivityTable({ items, total, page, pageSize, totalPages, onPageChange, onSelectEvent }: ActivityTableProps) {
  const outOfRange = items.length === 0 && total > 0 && page > 1;

  return (
    <SectionCard title={`Sự kiện hoạt động (${formatNumber(total)} bản ghi)`}>
      {outOfRange ? (
        <div className="activity-out-of-range" role="status">
          <p>
            Trang {formatNumber(page)} vượt quá số trang hiện có ({formatNumber(Math.max(totalPages, 1))} trang) cho tổng {formatNumber(total)} bản ghi.
          </p>
          <Button variant="primary" onClick={() => onPageChange(1)}>Quay lại trang 1</Button>
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title="Chưa có sự kiện hoạt động"
          description="Không có bản ghi nhật ký tổ chức nào khớp với bộ lọc hiện tại."
        />
      ) : (
        <>
          <div className="activity-table-wrap">
            <table className="activity-table">
              <caption className="sr-only">Bảng nhật ký hoạt động tổ chức</caption>
              <thead>
                <tr>
                  <th scope="col">Thời gian</th>
                  <th scope="col">Hành động</th>
                  <th scope="col">Actor ID</th>
                  <th scope="col">Tài nguyên</th>
                  <th scope="col">Course ID</th>
                  <th scope="col">Phiên bản</th>
                  <th scope="col">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {items.map(item => {
                  const label = ACTION_LABELS[item.action as ActivityAction];
                  return (
                    <tr key={item.id}>
                      <td className="nowrap">{formatInstant(item.createdAt)}</td>
                      <td>
                        <div className="activity-action-cell">
                          <code>{item.action}</code>
                          {label && <small>{label}</small>}
                        </div>
                      </td>
                      <td><code className="activity-id">{item.userId}</code></td>
                      <td>
                        {item.resourceType ? (
                          <span>{item.resourceType}{item.resourceId ? ` · ${item.resourceId}` : ""}</span>
                        ) : (
                          <span className="muted-copy">—</span>
                        )}
                      </td>
                      <td>{item.courseId ? <code className="activity-id">{item.courseId}</code> : <span className="muted-copy">—</span>}</td>
                      <td><span className="activity-version-badge">v{item.version}</span></td>
                      <td>
                        <Button
                          variant="ghost"
                          onClick={event => onSelectEvent(item.id, event.currentTarget)}
                        >
                          Chi tiết
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <Pagination page={page} pageSize={pageSize} total={total} onPageChange={onPageChange} />
          )}
        </>
      )}
    </SectionCard>
  );
}
