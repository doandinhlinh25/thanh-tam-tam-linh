import { useEffect, useState, type FormEvent } from "react";
import { SelectField } from "../../../shared/ui/Primitives";
import type { CourseSummary } from "../../workspace/api/workspaceApi.types";
import type { ArchivedFilter, PinnedFilter } from "../api/conversationLibraryApi.types";
import { MAX_SEARCH_QUERY_LENGTH, validateSearchQuery } from "../model/validation";

export interface ConversationFilterState {
  q: string;
  courseId: string;
  archived: ArchivedFilter;
  pinned: PinnedFilter;
  limit: number;
}

interface ConversationFilterBarProps {
  filters: ConversationFilterState;
  courses: CourseSummary[];
  coursesLoading?: boolean;
  onChange: (next: ConversationFilterState) => void;
}

export function ConversationFilterBar({
  filters,
  courses,
  coursesLoading = false,
  onChange,
}: ConversationFilterBarProps) {
  const [draftQuery, setDraftQuery] = useState(filters.q);
  const [queryError, setQueryError] = useState<string>();

  useEffect(() => {
    setDraftQuery(filters.q);
    setQueryError(undefined);
  }, [filters.q]);

  function handleSearchSubmit(event: FormEvent) {
    event.preventDefault();
    const checked = validateSearchQuery(draftQuery);
    if (!checked.ok) {
      setQueryError(checked.message);
      return;
    }
    setQueryError(undefined);
    onChange({ ...filters, q: checked.value });
  }

  function handleClearSearch() {
    setDraftQuery("");
    setQueryError(undefined);
    if (filters.q !== "") {
      onChange({ ...filters, q: "" });
    }
  }

  return (
    <form className="panel conversation-library-filters" onSubmit={handleSearchSubmit} aria-label="Tìm kiếm và lọc hội thoại">
      <div className="conversation-library-search-row">
        <label htmlFor="conv-search-input" className="sr-only">
          Tìm theo tiêu đề hội thoại
        </label>
        <input
          id="conv-search-input"
          type="search"
          value={draftQuery}
          maxLength={MAX_SEARCH_QUERY_LENGTH + 20}
          placeholder="Tìm theo tiêu đề hội thoại (tối đa 100 ký tự)…"
          onChange={(event) => {
            setDraftQuery(event.target.value);
            if (queryError) setQueryError(undefined);
          }}
        />
        <button type="submit" className="button button-primary">
          Tìm kiếm
        </button>
        {(draftQuery !== "" || filters.q !== "") && (
          <button type="button" className="button" onClick={handleClearSearch}>
            Xóa từ khóa
          </button>
        )}
      </div>
      {queryError && (
        <p role="alert" style={{ gridColumn: "1 / -1", margin: 0, color: "#991b1b" }}>
          {queryError}
        </p>
      )}

      <div>
        <label htmlFor="conv-filter-course">Môn học</label>
        <SelectField
          id="conv-filter-course"
          value={filters.courseId}
          disabled={coursesLoading}
          onChange={(event) => onChange({ ...filters, courseId: event.target.value })}
        >
          <option value="">Tất cả môn học</option>
          {courses.map((course) => (
            <option key={course.id} value={course.id}>
              {course.code} · {course.name}
            </option>
          ))}
        </SelectField>
      </div>

      <div>
        <label htmlFor="conv-filter-archived">Trạng thái lưu trữ</label>
        <SelectField
          id="conv-filter-archived"
          value={filters.archived}
          onChange={(event) =>
            onChange({ ...filters, archived: event.target.value as ArchivedFilter })
          }
        >
          <option value="active">Đang hoạt động</option>
          <option value="archived">Đã lưu trữ</option>
          <option value="all">Tất cả</option>
        </SelectField>
      </div>

      <div>
        <label htmlFor="conv-filter-pinned">Ghim</label>
        <SelectField
          id="conv-filter-pinned"
          value={filters.pinned}
          onChange={(event) =>
            onChange({ ...filters, pinned: event.target.value as PinnedFilter })
          }
        >
          <option value="all">Tất cả</option>
          <option value="true">Chỉ hội thoại đã ghim</option>
          <option value="false">Chưa ghim</option>
        </SelectField>
      </div>

      <div>
        <label htmlFor="conv-filter-limit">Số dòng / trang</label>
        <SelectField
          id="conv-filter-limit"
          value={String(filters.limit)}
          onChange={(event) => onChange({ ...filters, limit: Number(event.target.value) })}
        >
          <option value="10">10</option>
          <option value="20">20</option>
          <option value="50">50</option>
        </SelectField>
      </div>
    </form>
  );
}
