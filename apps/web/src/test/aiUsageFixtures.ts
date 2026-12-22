import type { AiUsageGroup, AiUsageQuota, AiUsageReport } from "../features/aiUsage/api/aiUsageApi.types";
import { courseId, tenantId } from "./workspaceFixtures";

export const aiUsageGroupDay: AiUsageGroup = {
  day: "2026-12-20",
  courseId: null,
  courseName: null,
  model: null,
  requestCount: 18,
  llmCallCount: 15,
  promptTokens: 3200,
  completionTokens: 980,
  totalTokens: 4180,
  invalidTokenRecordCount: 0,
  modelUnavailableRequests: 0,
};

export const aiUsageGroupCourseModel: AiUsageGroup = {
  day: "2026-12-20",
  courseId,
  courseName: "Triết học cơ bản",
  model: null,
  requestCount: 6,
  llmCallCount: 4,
  promptTokens: 800,
  completionTokens: 250,
  totalTokens: 1050,
  invalidTokenRecordCount: 1,
  modelUnavailableRequests: 2,
};

export const ownerQuotaDualLedger: AiUsageQuota = {
  scope: "tenant",
  day: "2026-12-20",
  resetAt: "2026-12-21T00:00:00Z",
  chatRuntime: {
    enabled: false,
    limit: null,
    used: 15,
    remaining: null,
    source: "chat.model_usage",
  },
  tenantReservations: {
    day: "2026-12-20",
    limit: 0,
    consumed: 0,
    remaining: 0,
    source: "tenant.chat_quota_daily",
    timezone: "Asia/Ho_Chi_Minh",
    resetAt: "2026-12-20T17:00:00Z",
    asOf: "2026-12-20T06:00:00Z",
  },
  perCourseOrModelLimits: false,
  historicalLimitSnapshots: false,
};

export function aiUsageReport(overrides: Partial<AiUsageReport> = {}): AiUsageReport {
  return {
    tenantId,
    from: "2026-12-14",
    to: "2026-12-21",
    timezone: "UTC",
    groupBy: "day",
    totals: {
      requestCount: 18,
      llmCallCount: 15,
      promptTokens: 3200,
      completionTokens: 980,
      totalTokens: 4180,
      invalidTokenRecordCount: 0,
      modelUnavailableRequests: 0,
    },
    items: [aiUsageGroupDay],
    page: 1,
    pageSize: 20,
    totalGroups: 1,
    totalPages: 1,
    asOf: "2026-12-20T06:00:00Z",
    scopeFingerprint: "fp-default",
    quota: ownerQuotaDualLedger,
    quotaVisibility: "tenant_managers_only",
    coverage: "persisted_course_chat_responses",
    ...overrides,
  };
}
