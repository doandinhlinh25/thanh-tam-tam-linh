export const CHAT_QUOTA_TIMEZONE = "Asia/Ho_Chi_Minh";
export const QUOTA_RECEIPT_RETENTION_SECONDS = 7 * 24 * 60 * 60;

/** Vietnam has a fixed UTC+07 offset for the supported operational period. */
export function quotaDay(now = new Date()) {
  if (!Number.isFinite(now.getTime())) throw new Error("Invalid quota clock");
  const date = new Date(now.getTime() + 7 * 3600000).toISOString().slice(0, 10);
  const start = new Date(date + "T00:00:00+07:00");
  const end = new Date(start.getTime() + 24 * 3600000);
  return { date, start, end, resetAt: end.toISOString(), timezone: CHAT_QUOTA_TIMEZONE };
}
