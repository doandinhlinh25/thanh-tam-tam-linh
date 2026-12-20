import Tenant from "../models/tenant.model";
import { DailyUsage } from "../models/quota-usage.model";
import { ServiceError } from "../helpers/error.helper";

/** Current UTC-day reservation ledger, distinct from Chat's persisted-answer ledger. */
export async function currentUsageQuota(tenantId: string) {
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const [tenant, usage] = await Promise.all([
    // Match QuotaService's hydrated model defaults for legacy tenant records.
    Tenant.findOne({ _id: tenantId, deleted: false, status: "active" })
      .select("quota.maxDailyChats"),
    DailyUsage.findOne({ tenantId, date: day }).lean()
  ]);
  const limit = tenant?.quota?.maxDailyChats;
  const consumed = usage?.chatCount ?? 0;
  if (!Number.isSafeInteger(limit) || limit! < 0 || !Number.isSafeInteger(consumed) || consumed < 0)
    throw new ServiceError("Không thể đọc quota hiện tại", 503, "DEPENDENCY_UNAVAILABLE");
  return { day, limit, consumed, remaining: Math.max(0, limit! - consumed),
    source: "tenant.daily_usage", asOf: now.toISOString() };
}
