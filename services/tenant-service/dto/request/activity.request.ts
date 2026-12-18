import { ActivityAction, activityActions, activityLimits } from "../../configs/activity.config";
import { ServiceError } from "../../helpers/error.helper";

export interface ActivityQuery {
  q: string; userId?: string; targetUserId?: string; courseId?: string; action?: ActivityAction;
  from: Date; to: Date; page: number; pageSize: number; format: "json" | "csv";
}
const invalid = () => new ServiceError("Bộ lọc nhật ký không hợp lệ!", 400, "VALIDATION_FAILED");
export function activityId(value: string) { if (!/^[a-f0-9]{24}$/.test(value)) throw invalid(); return value; }
export function parseActivityQuery(originalUrl: string, exporting = false, at = new Date()): ActivityQuery {
  const params = new URL(originalUrl, "http://activity.local").searchParams;
  const allowed = ["q", "userId", "targetUserId", "courseId", "action", "from", "to", ...(exporting ? ["format"] : ["page", "pageSize"])];
  for (const key of params.keys()) if (!allowed.includes(key) || params.getAll(key).length !== 1) throw invalid();
  const selector = (name: string) => params.has(name) ? activityId(params.get(name)!) : undefined;
  const integer = (name: string, fallback: number, max: number) => {
    const raw = params.get(name); if (raw === null) return fallback;
    if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) > max) throw invalid();
    return Number(raw);
  };
  const date = (name: string, fallback: Date) => {
    if (!params.has(name)) return fallback;
    const raw = params.get(name)!;
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.test(raw)) throw invalid();
    const [year, month, day] = raw.slice(0, 10).split("-").map(Number);
    const end = new Date(0); end.setUTCFullYear(year, month, 0);
    if (month < 1 || month > 12 || day < 1 || day > end.getUTCDate() || Number(raw.slice(11, 13)) > 23 ||
      Number(raw.slice(14, 16)) > 59 || Number(raw.slice(17, 19)) > 59) throw invalid();
    const value = new Date(raw); if (!Number.isFinite(value.getTime())) throw invalid(); return value;
  };
  const to = date("to", at), from = date("from", new Date(to.getTime() - 30 * 86400000));
  if (from >= to || to.getTime() - from.getTime() > activityLimits.windowDays * 86400000) throw invalid();
  const q = (params.get("q") || "").trim(); if (q.length > 100 || /[\u0000-\u001f]/.test(q)) throw invalid();
  const action = params.get("action") || undefined;
  if (params.has("action") && !activityActions.includes(action as ActivityAction)) throw invalid();
  const format = params.get("format") ?? "json"; if (!["json", "csv"].includes(format)) throw invalid();
  return { q, userId: selector("userId"), targetUserId: selector("targetUserId"), courseId: selector("courseId"),
    action: action as ActivityAction | undefined, from, to, page: integer("page", 1, 10000), pageSize: integer("pageSize", 20, 100), format: format as "json" | "csv" };
}
