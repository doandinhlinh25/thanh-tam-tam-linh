import type { AiUsageGroupBy, AiUsageQuery } from "../api/aiUsageApi.types";

export const MAX_RANGE_DAYS = 93;
export const MAX_MODEL_LENGTH = 128;
export const PAGE_SIZE_OPTIONS = [20, 50, 100] as const;

export interface AiUsageFilterDraft {
  from: string;
  to: string;
  courseId: string;
  model: string;
  groupBy: AiUsageGroupBy;
  pageSize: number;
}

export interface FilterValidationResult {
  valid: boolean;
  dateError?: string;
  modelError?: string;
}

export const defaultFilterDraft = (): AiUsageFilterDraft => ({
  from: "",
  to: "",
  courseId: "",
  model: "",
  groupBy: "day",
  pageSize: 20,
});

export function formatUtcDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseUtcDateMs(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== m || dt.getUTCDate() !== d) return null;
  return dt.getTime();
}

/**
 * Computes UTC [from, to) preset ending at tomorrow UTC (so today UTC is included).
 * days=7 -> [today-6, today+1) = 7 UTC days including today.
 */
export function utcPresetRange(days: 7 | 30 | 90, now: Date = new Date()): { from: string; to: string } {
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const dayMs = 86_400_000;
  return {
    from: formatUtcDate(new Date(todayUtc - (days - 1) * dayMs)),
    to: formatUtcDate(new Date(todayUtc + dayMs)),
  };
}

export function validateFilterDraft(draft: AiUsageFilterDraft): FilterValidationResult {
  let dateError: string | undefined;
  let modelError: string | undefined;

  const hasFrom = draft.from.length > 0;
  const hasTo = draft.to.length > 0;
  if (hasFrom !== hasTo) {
    dateError = "Cần nhập đủ cả ngày bắt đầu và ngày kết thúc (UTC), hoặc để trống cả hai để dùng mặc định 7 ngày.";
  } else if (hasFrom && hasTo) {
    const startMs = parseUtcDateMs(draft.from);
    const endMs = parseUtcDateMs(draft.to);
    if (startMs === null || endMs === null) {
      dateError = "Ngày phải đúng định dạng UTC YYYY-MM-DD.";
    } else {
      const diffDays = Math.round((endMs - startMs) / 86_400_000);
      if (diffDays < 1) {
        dateError = "Ngày kết thúc (không gồm ngày này) phải lớn hơn ngày bắt đầu ít nhất 1 ngày.";
      } else if (diffDays > MAX_RANGE_DAYS) {
        dateError = `Khoảng thời gian tối đa là ${MAX_RANGE_DAYS} ngày (hiện tại ${diffDays} ngày).`;
      }
    }
  }

  if (draft.model.length > 0) {
    if (draft.model.length > MAX_MODEL_LENGTH) {
      modelError = `Tên model tối đa ${MAX_MODEL_LENGTH} ký tự.`;
    } else if (draft.model !== draft.model.trim()) {
      modelError = "Tên model không được có khoảng trắng ở đầu hoặc cuối.";
    } else if (/[\u0000-\u001f\u007f]/.test(draft.model)) {
      modelError = "Tên model không được chứa ký tự điều khiển.";
    }
  }

  return { valid: !dateError && !modelError, dateError, modelError };
}

export function draftToQuery(draft: AiUsageFilterDraft, page = 1): AiUsageQuery {
  return {
    ...(draft.from ? { from: draft.from } : {}),
    ...(draft.to ? { to: draft.to } : {}),
    ...(draft.courseId ? { courseId: draft.courseId } : {}),
    ...(draft.model ? { model: draft.model } : {}),
    groupBy: draft.groupBy,
    page,
    pageSize: draft.pageSize,
  };
}
