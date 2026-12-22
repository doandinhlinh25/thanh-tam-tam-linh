import type { HttpOptions } from "../../../shared/api/httpTransport";
import {
  array,
  bool,
  count,
  id,
  instant,
  invalid,
  match,
  nullableCount,
  object,
  text,
  workspaceRequest,
} from "../../workspace/api/workspaceRequest";
import type {
  AiUsageGroup,
  AiUsageGroupBy,
  AiUsageMetrics,
  AiUsageQuery,
  AiUsageQuota,
  AiUsageReport,
  ChatRuntimeQuota,
  TenantReservationQuota,
} from "./aiUsageApi.types";

const GROUPS: readonly AiUsageGroupBy[] = ["day", "course", "model", "day-course-model"];
const UTC_DATE = /^\d{4}-\d{2}-\d{2}$/;

function utcDay(v: unknown): string {
  const s = text(v);
  if (!UTC_DATE.test(s)) throw invalid();
  const [y, m, d] = s.split("-").map(Number);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  if (parsed.getUTCFullYear() !== y || parsed.getUTCMonth() + 1 !== m || parsed.getUTCDate() !== d) throw invalid();
  return s;
}

const nullableUtcDay = (v: unknown) => (v === null ? null : utcDay(v));
const nullableText = (v: unknown) => (v === null ? null : text(v));

function groupByValue(v: unknown): AiUsageGroupBy {
  const s = text(v);
  if (!GROUPS.includes(s as AiUsageGroupBy)) throw invalid();
  return s as AiUsageGroupBy;
}

function decodeMetrics(v: unknown): AiUsageMetrics {
  const o = object(v);
  return {
    requestCount: count(o.requestCount),
    llmCallCount: count(o.llmCallCount),
    promptTokens: count(o.promptTokens),
    completionTokens: count(o.completionTokens),
    totalTokens: count(o.totalTokens),
    invalidTokenRecordCount: count(o.invalidTokenRecordCount),
    modelUnavailableRequests: count(o.modelUnavailableRequests),
  };
}

function decodeGroup(v: unknown): AiUsageGroup {
  const o = object(v);
  return {
    ...decodeMetrics(o),
    day: nullableUtcDay(o.day),
    courseId: nullableText(o.courseId),
    courseName: nullableText(o.courseName),
    model: nullableText(o.model),
  };
}

function decodeChatRuntime(v: unknown): ChatRuntimeQuota {
  const o = object(v);
  const source = text(o.source);
  if (source !== "chat.model_usage") throw invalid();
  return {
    enabled: bool(o.enabled),
    limit: nullableCount(o.limit),
    used: count(o.used),
    remaining: nullableCount(o.remaining),
    source: "chat.model_usage",
  };
}

function decodeTenantReservations(v: unknown): TenantReservationQuota | null {
  if (v === null) return null;
  const o = object(v);
  const source = text(o.source);
  const base = {
    day: utcDay(o.day),
    limit: count(o.limit),
    consumed: count(o.consumed),
    remaining: count(o.remaining),
    asOf: instant(o.asOf),
  };
  if (source === "tenant.daily_usage") return { ...base, source };
  // Tenant quota v1 (#94) counts per Vietnam day and carries its own reset time.
  if (source !== "tenant.chat_quota_daily") throw invalid();
  if (o.timezone !== undefined && o.timezone !== "Asia/Ho_Chi_Minh") throw invalid();
  return {
    ...base,
    source,
    timezone: "Asia/Ho_Chi_Minh",
    ...(o.resetAt === undefined || o.resetAt === null ? {} : { resetAt: instant(o.resetAt) }),
  };
}

function decodeQuota(v: unknown): AiUsageQuota | null {
  if (v === null) return null;
  const o = object(v);
  if (text(o.scope) !== "tenant") throw invalid();
  if (bool(o.perCourseOrModelLimits) !== false) throw invalid();
  if (bool(o.historicalLimitSnapshots) !== false) throw invalid();
  return {
    scope: "tenant",
    day: utcDay(o.day),
    resetAt: instant(o.resetAt),
    chatRuntime: decodeChatRuntime(o.chatRuntime),
    tenantReservations: decodeTenantReservations(o.tenantReservations),
    perCourseOrModelLimits: false,
    historicalLimitSnapshots: false,
  };
}

export function decodeAiUsageReport(
  v: unknown,
  expectedTenantId: string,
  expectedGroupBy?: AiUsageGroupBy,
  expectedPage?: number,
  expectedPageSize?: number,
): AiUsageReport {
  const o = object(v);
  const tenantId = id(o.tenantId);
  match(tenantId, expectedTenantId);
  if (text(o.timezone) !== "UTC") throw invalid();
  if (text(o.quotaVisibility) !== "tenant_managers_only") throw invalid();
  if (text(o.coverage) !== "persisted_course_chat_responses") throw invalid();
  const groupBy = groupByValue(o.groupBy);
  if (expectedGroupBy && groupBy !== expectedGroupBy) throw invalid();
  const items = array(o.items, decodeGroup);
  const page = count(o.page, 1);
  const pageSize = count(o.pageSize, 1);
  if (pageSize > 100 || items.length > 100 || items.length > pageSize) throw invalid();
  if (expectedPage !== undefined && page !== expectedPage) throw invalid();
  if (expectedPageSize !== undefined && pageSize !== expectedPageSize) throw invalid();
  return {
    tenantId,
    from: utcDay(o.from),
    to: utcDay(o.to),
    timezone: "UTC",
    groupBy,
    totals: decodeMetrics(o.totals),
    items,
    page,
    pageSize,
    totalGroups: count(o.totalGroups),
    totalPages: count(o.totalPages),
    asOf: instant(o.asOf),
    scopeFingerprint: text(o.scopeFingerprint),
    quota: decodeQuota(o.quota),
    quotaVisibility: "tenant_managers_only",
    coverage: "persisted_course_chat_responses",
  };
}

export function buildAiUsageQueryString(query: AiUsageQuery): string {
  const params = new URLSearchParams();
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  if (query.courseId) params.set("courseId", id(query.courseId));
  if (query.model !== undefined && query.model !== "") params.set("model", query.model);
  params.set("groupBy", query.groupBy);
  params.set("page", String(query.page));
  params.set("pageSize", String(query.pageSize));
  return params.toString();
}

export function createAiUsageApi(options: HttpOptions = {}) {
  return {
    async report(tenantId: string, query: AiUsageQuery, signal?: AbortSignal): Promise<AiUsageReport> {
      const safeTenant = id(tenantId);
      const qs = buildAiUsageQueryString(query);
      const data = await workspaceRequest(
        options,
        `/api/v1/tenants/${safeTenant}/ai-usage?${qs}`,
        "shared",
        signal,
        safeTenant,
      );
      return decodeAiUsageReport(data, safeTenant, query.groupBy, query.page, query.pageSize);
    },
  };
}

export const aiUsageApi = createAiUsageApi();
