import type { FormEvent } from "react";
import { Button, Pagination, SelectField } from "../../../shared/ui/Primitives";
import { DateField } from "../../../shared/ui/DateField";
import type { CourseSummary, PageInfo } from "../../workspace/api/workspaceApi.types";
import type { AiUsageGroupBy } from "../api/aiUsageApi.types";
import { PAGE_SIZE_OPTIONS, type AiUsageFilterDraft, type FilterValidationResult } from "../model/filters";

interface AiUsageFiltersProps {
  draft: AiUsageFilterDraft;
  validation: FilterValidationResult;
  courses: CourseSummary[];
  coursePagination?: PageInfo;
  coursesLoading: boolean;
  coursesError: boolean;
  disabled: boolean;
  onChange: (next: AiUsageFilterDraft) => void;
  onPreset: (days: 7 | 30 | 90) => void;
  onCoursePageChange: (page: number) => void;
  onApply: () => void;
  onReset: () => void;
}

export function AiUsageFilters({
  draft,
  validation,
  courses,
  coursePagination,
  coursesLoading,
  coursesError,
  disabled,
  onChange,
  onPreset,
  onCoursePageChange,
  onApply,
  onReset,
}: AiUsageFiltersProps) {
  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    onApply();
  }

  const hasAdvancedActive = Boolean(draft.model || validation.modelError);

  return (
    <form className="panel ai-usage-filters" onSubmit={handleSubmit} noValidate aria-label="Bộ lọc báo cáo tiêu thụ AI">
      <div className="ai-usage-presets" role="group" aria-label="Chọn nhanh khoảng ngày UTC">
        <span className="ai-usage-preset-label">Chọn nhanh:</span>
        <Button type="button" variant="ghost" disabled={disabled} onClick={() => onPreset(7)}>7 ngày qua</Button>
        <Button type="button" variant="ghost" disabled={disabled} onClick={() => onPreset(30)}>30 ngày qua</Button>
        <Button type="button" variant="ghost" disabled={disabled} onClick={() => onPreset(90)}>90 ngày qua</Button>
      </div>

      <div className="ai-usage-filter-grid">
        <div className="ai-usage-field">
          <label htmlFor="ai-usage-from">Từ ngày (UTC)</label>
          <DateField
            id="ai-usage-from"
            utc
            value={draft.from}
            aria-invalid={Boolean(validation.dateError)}
            aria-describedby={validation.dateError ? "ai-usage-date-error" : "ai-usage-date-hint"}
            onChange={value => onChange({ ...draft, from: value })}
          />
        </div>

        <div className="ai-usage-field">
          <label htmlFor="ai-usage-to">Đến ngày (UTC)</label>
          <DateField
            id="ai-usage-to"
            utc
            value={draft.to}
            aria-invalid={Boolean(validation.dateError)}
            aria-describedby={validation.dateError ? "ai-usage-date-error" : "ai-usage-date-hint"}
            onChange={value => onChange({ ...draft, to: value })}
          />
        </div>

        <div className="ai-usage-field">
          <label htmlFor="ai-usage-course">Môn học</label>
          <SelectField
            id="ai-usage-course"
            value={draft.courseId}
            disabled={coursesLoading}
            onChange={e => onChange({ ...draft, courseId: e.target.value })}
          >
            <option value="">Tất cả môn học được phép</option>
            {courses.map(course => (
              <option key={course.id} value={course.id}>{course.code} · {course.name}</option>
            ))}
          </SelectField>
          {coursesError && <small role="status">Không tải được danh sách môn học; vẫn có thể xem tất cả môn học được phép.</small>}
          {coursePagination && coursePagination.totalPages > 1 && (
            <Pagination
              page={coursePagination.page}
              pageSize={coursePagination.limit}
              total={coursePagination.total}
              onPageChange={onCoursePageChange}
            />
          )}
        </div>

        <div className="ai-usage-field">
          <label htmlFor="ai-usage-groupby">Nhóm theo</label>
          <SelectField
            id="ai-usage-groupby"
            value={draft.groupBy}
            onChange={e => onChange({ ...draft, groupBy: e.target.value as AiUsageGroupBy })}
          >
            <option value="day">Theo ngày (UTC)</option>
            <option value="course">Theo môn học</option>
            <option value="model">Theo model</option>
            <option value="day-course-model">Ngày · Môn học · Model</option>
          </SelectField>
        </div>

        <details className="activity-advanced-filters" open={hasAdvancedActive || undefined}>
          <summary>Bộ lọc nâng cao</summary>
          <div className="ai-usage-filter-grid">
            <div className="ai-usage-field">
              <label htmlFor="ai-usage-model">Model AI</label>
              <input
                id="ai-usage-model"
                type="text"
                value={draft.model}
                placeholder="Ví dụ: gpt-4o-mini"
                maxLength={128}
                aria-invalid={Boolean(validation.modelError)}
                aria-describedby={validation.modelError ? "ai-usage-model-error" : "ai-usage-model-hint"}
                onChange={e => onChange({ ...draft, model: e.target.value })}
              />
              {validation.modelError ? (
                <small id="ai-usage-model-error" role="alert" className="ai-usage-field-error">{validation.modelError}</small>
              ) : (
                <small id="ai-usage-model-hint">Để trống để xem mọi model; phân biệt chữ hoa/thường.</small>
              )}
            </div>

            <div className="ai-usage-field">
              <label htmlFor="ai-usage-pagesize">Số dòng mỗi trang</label>
              <SelectField
                id="ai-usage-pagesize"
                value={String(draft.pageSize)}
                onChange={e => onChange({ ...draft, pageSize: Number(e.target.value) })}
              >
                {PAGE_SIZE_OPTIONS.map(size => (
                  <option key={size} value={size}>{size} dòng</option>
                ))}
              </SelectField>
            </div>
          </div>
        </details>
      </div>

      {validation.dateError ? (
        <p id="ai-usage-date-error" role="alert" className="ai-usage-field-error">{validation.dateError}</p>
      ) : (
        <p id="ai-usage-date-hint" className="muted-copy">Để trống cả hai ngày để dùng mặc định 7 ngày UTC gần nhất (tối đa 93 ngày).</p>
      )}

      <div className="ai-usage-filter-actions">
        <Button type="submit" variant="primary" disabled={disabled}>Áp dụng bộ lọc</Button>
        <Button type="button" variant="ghost" disabled={disabled} onClick={onReset}>Đặt lại mặc định</Button>
      </div>
    </form>
  );
}
