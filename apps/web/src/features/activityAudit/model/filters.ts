import {
  ACTIVITY_ACTIONS,
  type ActivityAction,
  type ActivityExportFormat,
  type ActivityExportQuery,
  type ActivityFilterParams,
  type ActivityListQuery,
  type ActivityWindow,
} from "../api/activityAuditApi.types";

export const MAX_WINDOW_DAYS = 366;
export const MAX_QUERY_LENGTH = 100;
export const PAGE_SIZE_OPTIONS = [20, 50, 100] as const;

const OBJECT_ID = /^[a-f0-9]{24}$/;

export const ACTION_LABELS: Record<ActivityAction, string> = {
  tenant_write: "Ghi tổ chức (bản ghi cũ v1)",
  "tenant:create": "Tạo tổ chức",
  "tenant:update": "Cập nhật tổ chức",
  "tenant:status": "Đổi trạng thái tổ chức",
  "tenant:delete": "Xóa tổ chức",
  "tenant:settings:update": "Cập nhật cài đặt tổ chức",
  "tenant:quota:update": "Cập nhật hạn mức tổ chức",
  "course:create": "Tạo môn học",
  "course:update": "Cập nhật môn học",
  "course:delete": "Xóa môn học",
  "course:lecturer:assign": "Gán giảng viên môn học",
  "course:lecturer:remove": "Gỡ giảng viên môn học",
  "course:student:enroll": "Ghi danh học viên",
  "course:student:unenroll": "Hủy ghi danh học viên",
  "member:add": "Thêm thành viên",
  "member:role:update": "Đổi vai trò thành viên",
  "member:revoke": "Thu hồi thành viên",
  "invitation:create": "Tạo lời mời",
  "invitation:resend:requested": "Yêu cầu gửi lại lời mời",
  "invitation:revoke": "Thu hồi lời mời",
  "invitation:accept": "Chấp nhận lời mời",
};

export interface ActivityFilterDraft {
  q: string;
  action: ActivityAction | "";
  userId: string;
  targetUserId: string;
  courseId: string;
  fromLocal: string;
  toLocal: string;
  pageSize: number;
}

export interface ActivityValidationResult {
  valid: boolean;
  qError?: string;
  userIdError?: string;
  targetUserIdError?: string;
  courseIdError?: string;
  dateError?: string;
}

export const defaultActivityDraft = (): ActivityFilterDraft => ({
  q: "",
  action: "",
  userId: "",
  targetUserId: "",
  courseId: "",
  fromLocal: "",
  toLocal: "",
  pageSize: 20,
});

/** Format a Date into YYYY-MM-DDTHH:mm (UTC) for datetime-local input. */
export function toUtcInputValue(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

/** Convert datetime-local value (YYYY-MM-DDTHH:mm or with :ss) to strict RFC3339 UTC ISO string. */
export function localInputToUtcIso(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (!match) return null;
  const [, y, m, d, hh, mm, ss = "00"] = match;
  const iso = `${y}-${m}-${d}T${hh}:${mm}:${ss}Z`;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const dt = new Date(ms);
  if (
    dt.getUTCFullYear() !== Number(y) ||
    dt.getUTCMonth() + 1 !== Number(m) ||
    dt.getUTCDate() !== Number(d)
  ) {
    return null;
  }
  return iso;
}

export function utcPresetInputs(days: 7 | 30 | 90, now: Date = new Date()): { fromLocal: string; toLocal: string } {
  const end = new Date(now.getTime());
  end.setUTCSeconds(0, 0);
  const start = new Date(end.getTime() - days * 86_400_000);
  return { fromLocal: toUtcInputValue(start), toLocal: toUtcInputValue(end) };
}

export function validateActivityDraft(draft: ActivityFilterDraft, now: Date = new Date()): ActivityValidationResult {
  let qError: string | undefined;
  let userIdError: string | undefined;
  let targetUserIdError: string | undefined;
  let courseIdError: string | undefined;
  let dateError: string | undefined;

  const q = draft.q.trim();
  if (q.length > MAX_QUERY_LENGTH) {
    qError = `Từ khóa tối đa ${MAX_QUERY_LENGTH} ký tự.`;
  } else if (/[\u0000-\u001f]/.test(q)) {
    qError = "Từ khóa không được chứa ký tự điều khiển.";
  }

  const uid = draft.userId.trim();
  if (uid && !OBJECT_ID.test(uid)) userIdError = "Actor ID phải gồm đúng 24 ký tự hex (a-f, 0-9).";

  const tid = draft.targetUserId.trim();
  if (tid && !OBJECT_ID.test(tid)) targetUserIdError = "Target User ID phải gồm đúng 24 ký tự hex (a-f, 0-9).";

  const cid = draft.courseId.trim();
  if (cid && !OBJECT_ID.test(cid)) courseIdError = "Course ID phải gồm đúng 24 ký tự hex (a-f, 0-9).";

  const hasFrom = draft.fromLocal.trim().length > 0;
  const hasTo = draft.toLocal.trim().length > 0;
  if (hasFrom || hasTo) {
    const fromIso = hasFrom ? localInputToUtcIso(draft.fromLocal) : null;
    const toIso = hasTo ? localInputToUtcIso(draft.toLocal) : null;
    if ((hasFrom && !fromIso) || (hasTo && !toIso)) {
      dateError = "Thời gian phải đúng định dạng UTC (YYYY-MM-DDTHH:mm).";
    } else if (fromIso && toIso) {
      const diffMs = Date.parse(toIso) - Date.parse(fromIso);
      if (diffMs <= 0) {
        dateError = "Thời gian kết thúc phải lớn hơn thời gian bắt đầu.";
      } else if (diffMs > MAX_WINDOW_DAYS * 86_400_000) {
        dateError = `Khoảng thời gian tối đa là ${MAX_WINDOW_DAYS} ngày.`;
      }
    } else if (fromIso && !toIso) {
      const diffMs = now.getTime() - Date.parse(fromIso);
      if (diffMs <= 0) {
        dateError = "Thời gian bắt đầu phải nhỏ hơn thời điểm hiện tại.";
      } else if (diffMs > MAX_WINDOW_DAYS * 86_400_000) {
        dateError = `Khoảng thời gian tối đa là ${MAX_WINDOW_DAYS} ngày.`;
      }
    }
  }

  return {
    valid: !qError && !userIdError && !targetUserIdError && !courseIdError && !dateError,
    qError,
    userIdError,
    targetUserIdError,
    courseIdError,
    dateError,
  };
}

export function draftToFilterParams(draft: ActivityFilterDraft): ActivityFilterParams {
  const q = draft.q.trim();
  const userId = draft.userId.trim();
  const targetUserId = draft.targetUserId.trim();
  const courseId = draft.courseId.trim();
  const from = localInputToUtcIso(draft.fromLocal);
  const to = localInputToUtcIso(draft.toLocal);
  return {
    ...(q ? { q } : {}),
    ...(draft.action && ACTIVITY_ACTIONS.includes(draft.action) ? { action: draft.action } : {}),
    ...(userId ? { userId } : {}),
    ...(targetUserId ? { targetUserId } : {}),
    ...(courseId ? { courseId } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };
}

export function buildListQuery(
  filters: ActivityFilterParams,
  page: number,
  pageSize: number,
  paginationWindow?: ActivityWindow,
): ActivityListQuery {
  return {
    ...filters,
    from: filters.from ?? paginationWindow?.from,
    to: filters.to ?? paginationWindow?.to,
    page,
    pageSize,
  };
}

export function buildExportQuery(
  filters: ActivityFilterParams,
  format: ActivityExportFormat,
  pinnedWindow?: ActivityWindow,
): ActivityExportQuery {
  return {
    ...filters,
    from: filters.from ?? pinnedWindow?.from,
    to: filters.to ?? pinnedWindow?.to,
    format,
  };
}
