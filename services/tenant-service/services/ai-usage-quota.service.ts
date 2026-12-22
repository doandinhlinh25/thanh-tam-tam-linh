import mongoose from "mongoose";
import Tenant from "../models/tenant.model";
import { ChatDailyUsage, QuotaRequest } from "../models/quota-usage.model";
import { ServiceError } from "../helpers/error.helper";
import { effectiveQuota } from "../configs/quota-policy.config";
import { quotaDay } from "../helpers/quota-period.helper";
import { assertQuotaIndexesReady } from "../helpers/quota-index.helper";
import { verifyQuotaHistory } from "../helpers/chat-quota-history.helper";

/** Admission allowance uses Vietnam days; UTC daily_usage is analytics only. */
export async function currentUsageQuota(tenantId: string) {
  await assertQuotaIndexesReady();
  const now = new Date(), day = quotaDay(now);
  const tenant = await Tenant.findOne({ _id: tenantId, deleted: false, status: "active" });
  if (!tenant) throw new ServiceError("Tenant không khả dụng", 404, "QUOTA_CONTEXT_NOT_FOUND");
  const total = await ChatDailyUsage.findOne({ tenantId, date: day.date, userId: null }).lean();
  let consumed = total?.chatCount;
  if (!total) {
    // Read-only reconstruction agrees with the consume path; never reset missing history.
    await verifyQuotaHistory(tenantId, now);
    consumed = await QuotaRequest.countDocuments({ tenantId: new mongoose.Types.ObjectId(tenantId),
      createdAt: { $gte: day.start, $lt: day.end } });
  }
  const limit = effectiveQuota(tenant).maxDailyChats;
  if (!Number.isSafeInteger(consumed) || consumed! < 0)
    throw new ServiceError("Không thể đọc quota hiện tại", 503, "QUOTA_HISTORY_INCOMPLETE");
  return { day: day.date, limit, consumed: consumed!, remaining: Math.max(0, limit - consumed!),
    source: "tenant.chat_quota_daily", timezone: day.timezone, resetAt: day.resetAt, asOf: now.toISOString() };
}
