import type { FormEvent } from "react";
import { Button, Pagination, SelectField } from "../../../shared/ui/Primitives";
import { DateTimeField } from "../../../shared/ui/DateField";
import type { CourseSummary, PageInfo } from "../../workspace/api/workspaceApi.types";
import { ACTIVITY_ACTIONS, type ActivityAction } from "../api/activityAuditApi.types";
import {
  ACTION_LABELS,
  PAGE_SIZE_OPTIONS,
  type ActivityFilterDraft,
  type ActivityValidationResult,
} from "../model/filters";


const ACTION_GROUPS: { label: string; match: (action: string) => boolean }[] = [
  { label: "Tổ chức", match: action => action.startsWith("tenant") },
  { label: "Môn học", match: action => action.startsWith("course:") },
  { label: "Thành viên", match: action => action.startsWith("member:") },
  { label: "Lời mời", match: action => action.startsWith("invitation:") },
];

interface ActivityFiltersProps {
  draft: ActivityFilterDraft;
  validation: ActivityValidationResult;
  courses: CourseSummary[];
  coursePagination?: PageInfo;
  coursesLoading: boolean;
  coursesError: boolean;
  disabled: boolean;
  onChange: (next: ActivityFilterDraft) => void;
  onPreset: (days: 7 | 30 | 90) => void;
  onCoursePageChange: (page: number) => void;
  onApply: () => void;
  onReset: () => void;
}

export function ActivityFilters({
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
}: ActivityFiltersProps) {
  const courseSelectedInDropdown = courses.some(c => c.id === draft.courseId) ? draft.courseId : "";

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    onApply();
  }

  const hasAdvancedActive = Boolean(
    draft.userId ||
    draft.targetUserId ||
    draft.fromLocal ||
    draft.toLocal ||
    validation.courseIdError ||
    validation.userIdError ||
    validation.targetUserIdError ||
    validation.dateError,
  );

  return (
    <form className="panel activity-filters" onSubmit={handleSubmit} noValidate aria-label="Bộ lọc nhật ký hoạt động">
      <div className="activity-presets" role="group" aria-label="Chọn nhanh khoảng thời gian UTC">
        <span className="activity-preset-label">Chọn nhanh:</span>
        <Button type="button" variant="ghost" disabled={disabled} onClick={() => onPreset(7)}>7 ngày qua</Button>
        <Button type="button" variant="ghost" disabled={disabled} onClick={() => onPreset(30)}>30 ngày qua</Button>
        <Button type="button" variant="ghost" disabled={disabled} onClick={() => onPreset(90)}>90 ngày qua</Button>
      </div>

      <div className="activity-filter-grid">
        <div className="activity-field">
          <label htmlFor="activity-q">Tìm kiếm hành động</label>
          <input
            id="activity-q"
            type="text"
            value={draft.q}
            placeholder="Ví dụ: course hoặc member"
            maxLength={100}
            aria-invalid={Boolean(validation.qError)}
            aria-describedby={validation.qError ? "activity-q-error" : undefined}
            onChange={e => onChange({ ...draft, q: e.target.value })}
          />
          {validation.qError && <small id="activity-q-error" role="alert" className="activity-field-error">{validation.qError}</small>}
        </div>

        <div className="activity-field">
          <label htmlFor="activity-action">Hành động cụ thể</label>
          <SelectField
            id="activity-action"
            value={draft.action}
            onChange={e => onChange({ ...draft, action: e.target.value as ActivityAction | "" })}
          >
            <option value="">Tất cả hành động</option>
            {ACTION_GROUPS.map(group => (
              <optgroup key={group.label} label={group.label}>
                {ACTIVITY_ACTIONS.filter(group.match).map(act => <option key={act} value={act}>{ACTION_LABELS[act]}</option>)}
              </optgroup>
            ))}
          </SelectField>
        </div>

        <div className="activity-field">
          <label htmlFor="activity-course-select">Môn học hiện có</label>
          <SelectField
            id="activity-course-select"
            value={courseSelectedInDropdown}
            disabled={coursesLoading}
            onChange={e => onChange({ ...draft, courseId: e.target.value })}
          >
            <option value="">Tất cả môn học</option>
            {courses.map(course => (
              <option key={course.id} value={course.id}>{course.code} · {course.name}</option>
            ))}
          </SelectField>
           {coursesError && <small role="status">Không tải được danh sách môn học; bạn vẫn có thể dùng mã môn học trong bộ lọc nâng cao.</small>}
          {coursePagination && coursePagination.totalPages > 1 && (
            <Pagination
              page={coursePagination.page}
              pageSize={coursePagination.limit}
              total={coursePagination.total}
              onPageChange={onCoursePageChange}
            />
          )}
        </div>

        <details className="activity-advanced-filters" open={hasAdvancedActive || undefined}>
          <summary>Bộ lọc nâng cao</summary>
          <div className="activity-filter-grid">
            <div className="activity-field">
              <label htmlFor="activity-course-id">Mã môn học (dành cho môn đã xóa)</label>
              <input id="activity-course-id" type="text" value={draft.courseId} placeholder="Nhập mã 24 ký tự" maxLength={24} aria-invalid={Boolean(validation.courseIdError)} aria-describedby={validation.courseIdError ? "activity-course-error" : undefined} onChange={e => onChange({ ...draft, courseId: e.target.value })} />
              {validation.courseIdError && <small id="activity-course-error" role="alert" className="activity-field-error">{validation.courseIdError}</small>}
            </div>
            <div className="activity-field">
              <label htmlFor="activity-user-id">Mã người thực hiện <span className="sr-only">Actor ID</span></label>
              <input id="activity-user-id" type="text" value={draft.userId} placeholder="Nhập mã 24 ký tự" maxLength={24} aria-invalid={Boolean(validation.userIdError)} aria-describedby={validation.userIdError ? "activity-user-error" : undefined} onChange={e => onChange({ ...draft, userId: e.target.value })} />
              {validation.userIdError && <small id="activity-user-error" role="alert" className="activity-field-error">{validation.userIdError}</small>}
            </div>
            <div className="activity-field">
              <label htmlFor="activity-target-user-id">Mã người bị tác động</label>
              <input id="activity-target-user-id" type="text" value={draft.targetUserId} placeholder="Nhập mã 24 ký tự" maxLength={24} aria-invalid={Boolean(validation.targetUserIdError)} aria-describedby={validation.targetUserIdError ? "activity-target-error" : undefined} onChange={e => onChange({ ...draft, targetUserId: e.target.value })} />
              {validation.targetUserIdError && <small id="activity-target-error" role="alert" className="activity-field-error">{validation.targetUserIdError}</small>}
            </div>
            <div className="activity-field">
              <label htmlFor="activity-from">Từ thời điểm (UTC)</label>
              <DateTimeField id="activity-from" utc value={draft.fromLocal} aria-invalid={Boolean(validation.dateError)} aria-describedby={validation.dateError ? "activity-date-error" : "activity-date-hint"} onChange={value => onChange({ ...draft, fromLocal: value })} />
            </div>
            <div className="activity-field">
              <label htmlFor="activity-to">Đến thời điểm (UTC)</label>
              <DateTimeField id="activity-to" utc value={draft.toLocal} aria-invalid={Boolean(validation.dateError)} aria-describedby={validation.dateError ? "activity-date-error" : "activity-date-hint"} onChange={value => onChange({ ...draft, toLocal: value })} />
            </div>
            <div className="activity-field">
              <label htmlFor="activity-pagesize">Số dòng mỗi trang</label>
              <SelectField id="activity-pagesize" value={String(draft.pageSize)} onChange={e => onChange({ ...draft, pageSize: Number(e.target.value) })}>
                {PAGE_SIZE_OPTIONS.map(size => <option key={size} value={size}>{size} dòng</option>)}
              </SelectField>
            </div>
          </div>
        </details>
      </div>

      {validation.dateError ? (
        <p id="activity-date-error" role="alert" className="activity-field-error">{validation.dateError}</p>
      ) : (
        <p id="activity-date-hint" className="muted-copy">Để trống thời gian để dùng mặc định 30 ngày gần nhất (tối đa 366 ngày).</p>
      )}

      <div className="activity-filter-actions">
        <Button type="submit" variant="primary" disabled={disabled}>Áp dụng bộ lọc</Button>
        <Button type="button" variant="ghost" disabled={disabled} onClick={onReset}>Đặt lại mặc định</Button>
      </div>
    </form>
  );
}
