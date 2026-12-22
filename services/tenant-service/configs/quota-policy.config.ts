import { ServiceError } from "../helpers/error.helper";

export const QUOTA_KEYS = ["maxUsers", "maxCourses", "maxStorageMB", "maxDailyChats", "maxDailyChatsPerUser"] as const;
export type QuotaKey = typeof QUOTA_KEYS[number];
export type TenantQuota = Record<QuotaKey, number>;
export type TenantPlan = "free" | "pro" | "enterprise";

export const PLAN_QUOTAS: Readonly<Record<TenantPlan, Readonly<TenantQuota>>> = Object.freeze({
  free: Object.freeze({ maxUsers: 50, maxCourses: 10, maxStorageMB: 500, maxDailyChats: 100, maxDailyChatsPerUser: 20 }),
  pro: Object.freeze({ maxUsers: 500, maxCourses: 100, maxStorageMB: 10240, maxDailyChats: 2000, maxDailyChatsPerUser: 50 }),
  enterprise: Object.freeze({ maxUsers: 5000, maxCourses: 1000, maxStorageMB: 102400, maxDailyChats: 20000, maxDailyChatsPerUser: 100 })
});

export function planQuota(plan: string = "free"): TenantQuota {
  if (!Object.hasOwn(PLAN_QUOTAS, plan)) throw new ServiceError("Gói tenant không hợp lệ!", 400, "VALIDATION_FAILED");
  return { ...PLAN_QUOTAS[plan as TenantPlan] };
}

/** Stored overrides win, including zero. Missing fields alone inherit the plan. */
export function effectiveQuota(tenant: { plan?: string; quota?: Partial<TenantQuota> | null }): TenantQuota {
  const quota = planQuota(tenant.plan);
  if (tenant.quota !== undefined && (tenant.quota === null || typeof tenant.quota !== "object" ||
      Object.prototype.toString.call(tenant.quota) !== "[object Object]" || "_bsontype" in tenant.quota))
    throw new ServiceError("Quota tenant cần đối soát!", 503, "QUOTA_POLICY_INVALID");
  for (const key of QUOTA_KEYS) {
    const value = tenant.quota?.[key];
    if (value !== undefined) {
      if (!Number.isSafeInteger(value) || value < 0) throw new ServiceError("Quota tenant cần đối soát!", 503, "QUOTA_POLICY_INVALID");
      quota[key] = value;
    }
  }
  if (!Number.isSafeInteger(quota.maxStorageMB * 1048576)) throw new ServiceError("Quota dung lượng không hợp lệ!", 503, "QUOTA_POLICY_INVALID");
  return quota;
}

export function planRank(plan: TenantPlan): number { return ["free", "pro", "enterprise"].indexOf(plan); }
