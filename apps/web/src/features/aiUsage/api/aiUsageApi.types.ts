export type AiUsageGroupBy = "day" | "course" | "model" | "day-course-model";

export interface AiUsageQuery {
  from?: string;
  to?: string;
  courseId?: string;
  model?: string;
  groupBy: AiUsageGroupBy;
  page: number;
  pageSize: number;
}

export interface AiUsageMetrics {
  requestCount: number;
  llmCallCount: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  invalidTokenRecordCount: number;
  modelUnavailableRequests: number;
}

export interface AiUsageGroup extends AiUsageMetrics {
  day: string | null;
  courseId: string | null;
  courseName: string | null;
  model: string | null;
}

export interface ChatRuntimeQuota {
  enabled: boolean;
  limit: number | null;
  used: number;
  remaining: number | null;
  source: "chat.model_usage";
}

interface TenantReservationCounters {
  day: string;
  limit: number;
  consumed: number;
  remaining: number;
  asOf: string;
}

/** Older Tenant builds: counted per UTC day. */
export interface LegacyTenantReservationQuota extends TenantReservationCounters {
  source: "tenant.daily_usage";
}

/** Tenant quota v1: the allowance Chat enforces, counted per Vietnam day. */
export interface TenantChatQuota extends TenantReservationCounters {
  source: "tenant.chat_quota_daily";
  timezone: "Asia/Ho_Chi_Minh";
  resetAt: string;
}

export type TenantReservationQuota = LegacyTenantReservationQuota | TenantChatQuota;

export interface AiUsageQuota {
  scope: "tenant";
  day: string;
  resetAt: string;
  chatRuntime: ChatRuntimeQuota;
  tenantReservations: TenantReservationQuota | null;
  perCourseOrModelLimits: false;
  historicalLimitSnapshots: false;
}

export interface AiUsageReport {
  tenantId: string;
  from: string;
  to: string;
  timezone: "UTC";
  groupBy: AiUsageGroupBy;
  totals: AiUsageMetrics;
  items: AiUsageGroup[];
  page: number;
  pageSize: number;
  totalGroups: number;
  totalPages: number;
  asOf: string;
  scopeFingerprint: string;
  quota: AiUsageQuota | null;
  quotaVisibility: "tenant_managers_only";
  coverage: "persisted_course_chat_responses";
}
