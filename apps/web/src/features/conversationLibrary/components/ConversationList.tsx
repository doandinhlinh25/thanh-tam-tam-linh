import { EmptyState } from "../../../shared/ui/Primitives";
import type { CourseSummary } from "../../workspace/api/workspaceApi.types";
import type { ConversationSummary } from "../api/conversationLibraryApi.types";

interface ConversationListProps {
  items: ConversationSummary[];
  coursesById: Map<string, CourseSummary>;
  selectedId: string | null;
  pageNumber: number;
  hasPrev: boolean;
  nextCursor: string | null;
  isLoading: boolean;
  onSelect: (conversationId: string) => void;
  onPrevPage: () => void;
  onNextPage: () => void;
  onFirstPage: () => void;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "Chưa có";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("vi-VN");
}

function displayTitle(item: ConversationSummary): string {
  return item.title && item.title.trim() ? item.title : "Hội thoại chưa đặt tên";
}

export function ConversationList({
  items,
  coursesById,
  selectedId,
  pageNumber,
  hasPrev,
  nextCursor,
  isLoading,
  onSelect,
  onPrevPage,
  onNextPage,
  onFirstPage,
}: ConversationListProps) {
  if (isLoading) {
    return (
      <section className="panel" aria-label="Danh sách hội thoại">
        <p role="status">Đang tải danh sách hội thoại…</p>
      </section>
    );
  }

  return (
    <section className="panel" aria-label="Danh sách hội thoại">
      {items.length === 0 ? (
        nextCursor ? (
          <div className="conversation-status-banner" role="status">
            <p style={{ margin: "0 0 0.5rem" }}>
              Không có hội thoại khả dụng trên trang {pageNumber} (một số mục có thể thuộc môn học
              bạn không còn quyền truy cập), nhưng vẫn còn dữ liệu ở trang tiếp theo.
            </p>
            <div className="conversation-cursor-actions">
              <button type="button" className="button button-primary" onClick={onNextPage}>
                Trang tiếp
              </button>
              {hasPrev && (
                <button type="button" className="button" onClick={onFirstPage}>
                  Về trang đầu
                </button>
              )}
            </div>
          </div>
        ) : (
          <EmptyState
            title="Chưa có hội thoại phù hợp"
            description={
              hasPrev
                ? "Không còn hội thoại nào ở trang này. Bạn có thể quay về trang đầu."
                : "Thử thay đổi bộ lọc hoặc từ khóa tìm kiếm."
            }
          />
        )
      ) : (
        <ul className="conversation-list">
          {items.map((item) => {
            const title = displayTitle(item);
            const course = item.courseId ? coursesById.get(item.courseId) : undefined;
            const courseLabel = item.courseId
              ? course
                ? `${course.code} · ${course.name}`
                : `Môn học ${item.courseId}`
              : "Không gắn môn học";
            const isSelected = selectedId === item.conversationId;

            return (
              <li
                key={item.conversationId}
                className="conversation-list-item"
                data-selected={isSelected ? "true" : "false"}
              >
                <div className="conversation-item-top">
                  <h3 className="conversation-item-title">{title}</h3>
                  <div className="conversation-badges">
                    {item.pinned && (
                      <span className="conversation-badge conversation-badge-pinned">Đã ghim</span>
                    )}
                    {item.archived && (
                      <span className="conversation-badge conversation-badge-archived">
                        Đã lưu trữ
                      </span>
                    )}
                  </div>
                </div>
                <div className="conversation-item-meta">
                  <span>{courseLabel}</span>
                  <span>Cập nhật: {formatDateTime(item.updatedAt)}</span>
                  <span>Tin nhắn cuối: {formatDateTime(item.lastMessageAt)}</span>
                </div>
                <div>
                  <button
                    type="button"
                    className="button"
                    aria-pressed={isSelected}
                    aria-label={`Xem chi tiết hội thoại ${title}`}
                    onClick={() => onSelect(item.conversationId)}
                  >
                    {isSelected ? "Đang xem" : "Chi tiết"}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {(hasPrev || nextCursor !== null) && (
        <nav className="conversation-cursor-nav" aria-label="Phân trang danh sách hội thoại">
          <span>Trang {pageNumber}</span>
          <div className="conversation-cursor-actions">
            {hasPrev && (
              <button type="button" className="button" onClick={onFirstPage}>
                Về trang đầu
              </button>
            )}
            <button type="button" className="button" disabled={!hasPrev} onClick={onPrevPage}>
              Trang trước
            </button>
            <button
              type="button"
              className="button button-primary"
              disabled={nextCursor === null}
              onClick={onNextPage}
            >
              Trang tiếp
            </button>
          </div>
        </nav>
      )}
    </section>
  );
}
