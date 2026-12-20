import { isAborted, sendHttp, type HttpOptions } from "../../../shared/api/httpTransport";
import {
  array,
  bool,
  count,
  id,
  instant,
  invalid,
  match,
  object,
  text,
  WorkspaceError,
  workspaceRequest,
} from "../../workspace/api/workspaceRequest";
import type {
  ActivityCoverage,
  ActivityEvent,
  ActivityExportFile,
  ActivityExportQuery,
  ActivityFilterParams,
  ActivityListQuery,
  ActivityListResponse,
  ActivityResourceType,
  ActivityWindow,
} from "./activityAuditApi.types";

const RESOURCE_TYPES: readonly ActivityResourceType[] = ["tenant", "course", "member", "invitation"];

const nullableId = (v: unknown) => (v === null ? null : id(v));

function nullableResourceType(v: unknown): ActivityResourceType | null {
  if (v === null) return null;
  const s = text(v);
  if (!RESOURCE_TYPES.includes(s as ActivityResourceType)) throw invalid();
  return s as ActivityResourceType;
}

export function decodeActivityEvent(v: unknown, expectedTenantId: string, expectedEventId?: string): ActivityEvent {
  const o = object(v);
  const eventId = id(o.id);
  const tenantId = id(o.tenantId);
  match(tenantId, expectedTenantId);
  match(eventId, expectedEventId);
  const version = count(o.version, 1);
  if (version !== 1 && version !== 2) throw invalid();
  if (text(o.source) !== "tenant") throw invalid();
  if (text(o.outcome) !== "committed") throw invalid();
  return {
    id: eventId,
    tenantId,
    userId: id(o.userId),
    action: text(o.action),
    version,
    source: "tenant",
    outcome: "committed",
    courseId: nullableId(o.courseId),
    resourceType: nullableResourceType(o.resourceType),
    resourceId: nullableId(o.resourceId),
    targetUserId: nullableId(o.targetUserId),
    createdAt: instant(o.createdAt),
  };
}

function decodeWindow(v: unknown): ActivityWindow {
  const o = object(v);
  return { from: instant(o.from), to: instant(o.to) };
}

function decodeCoverage(v: unknown): ActivityCoverage {
  const o = object(v);
  const sources = array(o.sources, text);
  if (sources.length !== 1 || sources[0] !== "tenant") throw invalid();
  if (bool(o.includesFailedAttempts) !== false) throw invalid();
  if (text(o.legacyCourseAttribution) !== "unavailable") throw invalid();
  return { sources: ["tenant"], includesFailedAttempts: false, legacyCourseAttribution: "unavailable" };
}

export function decodeActivityList(
  v: unknown,
  expectedTenantId: string,
  expectedPage?: number,
  expectedPageSize?: number,
): ActivityListResponse {
  const o = object(v);
  const items = array(o.items, item => decodeActivityEvent(item, expectedTenantId));
  const page = count(o.page, 1);
  const pageSize = count(o.pageSize, 1);
  if (pageSize > 100 || items.length > 100 || items.length > pageSize) throw invalid();
  if (expectedPage !== undefined && page !== expectedPage) throw invalid();
  if (expectedPageSize !== undefined && pageSize !== expectedPageSize) throw invalid();
  return {
    items,
    total: count(o.total),
    page,
    pageSize,
    totalPages: count(o.totalPages),
    window: decodeWindow(o.window),
    coverage: decodeCoverage(o.coverage),
  };
}

function appendFilterParams(params: URLSearchParams, filters: ActivityFilterParams) {
  if (filters.q) params.set("q", filters.q);
  if (filters.userId) params.set("userId", id(filters.userId));
  if (filters.targetUserId) params.set("targetUserId", id(filters.targetUserId));
  if (filters.courseId) params.set("courseId", id(filters.courseId));
  if (filters.action) params.set("action", filters.action);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
}

export function buildActivityListQueryString(query: ActivityListQuery): string {
  const params = new URLSearchParams();
  appendFilterParams(params, query);
  params.set("page", String(query.page));
  params.set("pageSize", String(query.pageSize));
  return params.toString();
}

export function buildActivityExportQueryString(query: ActivityExportQuery): string {
  const params = new URLSearchParams();
  appendFilterParams(params, query);
  params.set("format", query.format);
  return params.toString();
}

export function extractSafeExportFilename(header: string | null, tenantId: string, format: "csv" | "json"): string {
  const fallback = `activity-${tenantId}.${format}`;
  if (!header) return fallback;
  const matchName = /filename="([^"]+)"/i.exec(header);
  const candidate = matchName?.[1]?.trim();
  return candidate === fallback ? candidate : fallback;
}

export function createActivityAuditApi(options: HttpOptions = {}) {
  return {
    async list(tenantId: string, query: ActivityListQuery, signal?: AbortSignal): Promise<ActivityListResponse> {
      const safeTenant = id(tenantId);
      const qs = buildActivityListQueryString(query);
      const data = await workspaceRequest(
        options,
        `/api/v1/tenants/${safeTenant}/activity?${qs}`,
        "reporting",
        signal,
        safeTenant,
      );
      return decodeActivityList(data, safeTenant, query.page, query.pageSize);
    },

    async detail(tenantId: string, eventId: string, signal?: AbortSignal): Promise<ActivityEvent> {
      const safeTenant = id(tenantId);
      const safeEvent = id(eventId);
      const data = await workspaceRequest(
        options,
        `/api/v1/tenants/${safeTenant}/activity/${safeEvent}`,
        "reporting",
        signal,
        safeTenant,
      );
      return decodeActivityEvent(data, safeTenant, safeEvent);
    },

    async exportFile(tenantId: string, query: ActivityExportQuery, signal?: AbortSignal): Promise<ActivityExportFile> {
      const safeTenant = id(tenantId);
      const qs = buildActivityExportQueryString(query);
      const response = await sendHttp(
        `/api/v1/tenants/${safeTenant}/activity/export?${qs}`,
        { signal, cache: "no-store", headers: { "X-Tenant-Id": safeTenant } },
        options,
      );

      if (!response.ok) {
        const retry = response.headers.get("Retry-After");
        const retryTime = retry && /^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : retry ? Date.parse(retry) : NaN;
        const retryAt = Number.isFinite(retryTime) && retryTime > Date.now() ? retryTime : undefined;
        let body: unknown;
        try {
          body = await response.json();
        } catch (error) {
          if (isAborted(error, signal)) throw new WorkspaceError("aborted", response.status);
          throw new WorkspaceError("http", response.status, undefined, retryAt);
        }
        if (body && typeof body === "object" && !Array.isArray(body)) {
          const rec = body as Record<string, unknown>;
          if (rec.code === "error" && typeof rec.message === "string") {
            const reason = typeof rec.reasonCode === "string" ? rec.reasonCode : undefined;
            throw new WorkspaceError("api", response.status, reason, retryAt);
          }
        }
        throw new WorkspaceError("http", response.status, undefined, retryAt);
      }

      if (response.status !== 200) throw invalid();
      const expectedMime = query.format === "csv" ? "text/csv" : "application/json";
      const rawContentType = response.headers.get("Content-Type");
      if (rawContentType && !rawContentType.toLowerCase().startsWith(expectedMime)) {
        throw invalid();
      }
      let blob: Blob;
      try {
        blob = await response.blob();
      } catch (error) {
        if (isAborted(error, signal)) throw new WorkspaceError("aborted", response.status);
        throw new WorkspaceError("invalid-response", response.status);
      }
      const contentType = rawContentType || `${expectedMime}; charset=utf-8`;
      const filename = extractSafeExportFilename(response.headers.get("Content-Disposition"), safeTenant, query.format);
      return { blob, filename, contentType };
    },
  };
}

export const activityAuditApi = createActivityAuditApi();
