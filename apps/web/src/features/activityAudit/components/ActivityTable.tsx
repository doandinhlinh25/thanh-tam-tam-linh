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
  currentUserId?: string;
  courses?: { id: string; code: string; name: string }[];
}

const RESOURCE_LABELS: Record<string, string> = {
  course: "Môn học",
  member: "Thành viên",
  tenant: "Tổ chức",
  document: "Tài liệu",
  invitation: "Lời mời",
};

export function ActivityTable({ items, total, page, pageSize, totalPages, onPageChange, onSelectEvent, currentUserId, courses = [] }: ActivityTableProps) {
  const courseCell = (id: string) => {
    const course = courses.find(entry => entry.id === id);
    return course
      ? <span title={id}>{course.code} · {course.name}</span>
      : <code className="activity-id" title={id}>{id}</code>;
  };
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
                  <th scope="col">Người thực hiện</th>
                  <th scope="col">Tài nguyên</th>
                  <th scope="col">Môn học</th>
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
                           <span>{label ?? "Hoạt động khác"}<span className="sr-only">{item.action}</span></span>
                        </div>
                      </td>
                      <td>{item.userId === currentUserId ? <span title={item.userId}>Bạn</span> : <code className="activity-id" title={item.userId}>{item.userId}</code>}</td>
                      <td>
                        {item.resourceType ? (
                          <span>{RESOURCE_LABELS[item.resourceType] ?? item.resourceType}</span>
                        ) : (
                          <span className="muted-copy">—</span>
                        )}
                      </td>
                      <td>{item.courseId ? courseCell(item.courseId) : <span className="muted-copy">—</span>}</td>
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
