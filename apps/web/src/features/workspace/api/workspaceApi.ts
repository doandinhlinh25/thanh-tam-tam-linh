import { ApiError } from "../../../shared/api/apiError";
import { isAborted, sendHttp, type HttpOptions } from "../../../shared/api/httpTransport";
import type { CourseSummary, Dashboard, DocumentFilters, DocumentMetadata, DocumentPage, DocumentReference, DocumentSummary, PageInfo, ProcessingAttemptDetail, ProcessingState, RawDocumentStatus, ReprocessAvailability, Scope, Section, TenantSummary, UploadedCourseDocument } from "./workspaceApi.types";

export class WorkspaceError extends ApiError {
  constructor(kind: ApiError["kind"], status?: number, code?: string, readonly retryAt?: number) {
    super("Không thể đọc dữ liệu.", kind, status, code);
  }
}
const invalid = () => new WorkspaceError("invalid-response");
const object = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw invalid();
  return v as Record<string, unknown>;
};
const text = (v: unknown): string => { if (typeof v !== "string") throw invalid(); return v; };
const bool = (v: unknown): boolean => { if (typeof v !== "boolean") throw invalid(); return v; };
const count = (v: unknown, min = 0): number => {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < min) throw invalid(); return v;
};
const nullableCount = (v: unknown) => v === null ? null : count(v);
const instant = (v: unknown): string => { const s = text(v); if (!Number.isFinite(Date.parse(s))) throw invalid(); return s; };
const nullableInstant = (v: unknown) => v === null ? null : instant(v);
const id = (v: unknown): string => { const s = text(v); if (!/^[a-f0-9]{24}$/.test(s)) throw invalid(); return s; };
const segment = (v: string): string => {
  if (!v || v === "." || v === ".." || /[\s/\\?#\u0000-\u001f]/.test(v)) throw invalid();
  return encodeURIComponent(v);
};
const statuses = ["pending", "processing", "completed", "failed"] as const;
const rawStatuses: readonly RawDocumentStatus[] = ["UPLOADED", "QUEUED", "PROCESSING", "READY", "FAILED", "DELETING", "DELETED"];
const reprocessReasonCodes = ["FEATURE_DISABLED", "REPROCESS_NOT_ALLOWED"] as const;
const status = (v: unknown) => { if (!statuses.includes(v as typeof statuses[number])) throw invalid(); return v as typeof statuses[number]; };
const rawStatus = (v: unknown): RawDocumentStatus => {
  const s = text(v);
  if (!rawStatuses.includes(s as RawDocumentStatus)) throw invalid();
  return s as RawDocumentStatus;
};
const reprocessAvailability = (value: unknown): ReprocessAvailability => {
  const v = object(value);
  const reason = v.reasonCode === null ? null : text(v.reasonCode);
  if (reason !== null && !reprocessReasonCodes.includes(reason as typeof reprocessReasonCodes[number])) throw invalid();
  return { enabled: bool(v.enabled), stateEligible: bool(v.stateEligible), reasonCode: reason as ReprocessAvailability["reasonCode"] };
};
const uploadedDocument = (value: unknown, tenantId: string, courseId: string): UploadedCourseDocument => {
  const v = object(value);
  const documentId = text(v.documentId);
  segment(documentId);
  match(id(v.tenantId), tenantId);
  match(id(v.courseId), courseId);
  return {
    documentId, tenantId, courseId, fileName: text(v.fileName),
    status: rawStatus(v.status), documentVersion: count(v.documentVersion, 1),
    pageCount: nullableCount(v.pageCount), failureCode: v.failureCode === null ? null : text(v.failureCode),
    createdAt: instant(v.createdAt), updatedAt: instant(v.updatedAt),
  };
};
const attemptDetail = (value: unknown): ProcessingAttemptDetail => {
  const v = object(value);
  const e = v.error === null ? null : object(v.error);
  return {
    attemptId: text(v.attemptId), jobId: text(v.jobId), status: text(v.status),
    stage: v.stage === null ? null : text(v.stage), documentVersion: count(v.documentVersion, 1),
    createdAt: nullableInstant(v.createdAt), startedAt: nullableInstant(v.startedAt),
    finishedAt: nullableInstant(v.finishedAt), heartbeatAt: nullableInstant(v.heartbeatAt),
    queuedAt: nullableInstant(v.queuedAt), leaseExpiresAt: nullableInstant(v.leaseExpiresAt),
    leaseExpired: bool(v.leaseExpired),
    error: e === null ? null : { reasonCode: text(e.reasonCode), message: text(e.message), retryable: bool(e.retryable) },
    pageCount: v.pageCount === null ? null : count(v.pageCount, 1),
    chunkCount: nullableCount(v.chunkCount),
  };
};
const mapKongUploadError = (httpStatus: number, message: string): string | undefined => {
  if (httpStatus === 401) return "SESSION_INVALID";
  if (httpStatus === 403) {
    if (message === "Origin is not allowed.") return "ORIGIN_NOT_ALLOWED";
    if (message === "CSRF proof required.") return "CSRF_REQUIRED";
    return "ACCESS_DENIED";
  }
  if (httpStatus === 503) return "DEPENDENCY_UNAVAILABLE";
  return undefined;
};
const array = <T>(v: unknown, decode: (item: unknown) => T): T[] => { if (!Array.isArray(v)) throw invalid(); return v.map(decode); };
const match = (actual: string, expected?: string) => { if (expected !== undefined && actual !== expected) throw invalid(); };
const unique = <T extends { id: string }>(items: T[]) => { if (new Set(items.map(item => item.id)).size !== items.length) throw invalid(); return items; };

function metadata(value: unknown, scope: Pick<Scope, "tenantId" | "courseId">, reference?: DocumentReference): DocumentSummary {
  const v = object(value);
  const tenantId = id(v.tenantId), courseId = id(v.courseId), documentId = text(v.id);
  segment(documentId); match(tenantId, scope.tenantId); match(courseId, scope.courseId);
  match(documentId, reference?.id); match(courseId, reference?.courseId);
  return { id: documentId, tenantId, courseId, fileName: text(v.fileName), byteSize: count(v.byteSize),
    documentVersion: count(v.documentVersion, 1), pageCount: nullableCount(v.pageCount), chunkCount: nullableCount(v.chunkCount),
    rawStatus: v.rawStatus === null ? null : text(v.rawStatus), uiStatus: status(v.uiStatus),
    createdAt: nullableInstant(v.createdAt), updatedAt: nullableInstant(v.updatedAt), finishedAt: nullableInstant(v.finishedAt),
    excerptAvailable: bool(v.excerptAvailable) };
}
function documentMetadata(value: unknown, scope: Pick<Scope, "tenantId" | "courseId">, reference?: DocumentReference): DocumentMetadata {
  const v = object(value), summary = metadata(v, scope, reference);
  const e = v.error === null ? null : object(v.error);
  const extractedText = v.extractedText === null ? null : text(v.extractedText);
  if (extractedText !== null && extractedText.length > 4000) throw invalid();
  if (summary.excerptAvailable !== (extractedText !== null)) throw invalid();
  return { ...summary, extractedText, error: e === null ? null : { reasonCode: text(e.reasonCode), message: text(e.message), retryable: bool(e.retryable) } };
}
function pageInfo(v: unknown, expectedPage: number): PageInfo {
  const p = object(v), page = count(p.page, 1), limit = count(p.limit, 1), total = count(p.total), totalPages = count(p.totalPages);
  if (page !== expectedPage || limit > 100 || totalPages !== Math.ceil(total / limit)) throw invalid();
  return { page, limit, total, totalPages };
}
function section<T>(value: unknown, decode: (v: unknown) => T): Section<T> {
  const v = object(value);
  if (!bool(v.available)) { if (v.values !== null) throw invalid(); return { available: false, values: null }; }
  return { available: true, values: decode(v.values), ...(v.asOf !== undefined ? { asOf: instant(v.asOf) } : {}) };
}

/** Per-operation envelopes; shared transport never guesses between backend DTOs. */
export function createWorkspaceApi(options: HttpOptions = {}) {
  async function request(path: string, config: {
    envelope: "shared" | "reporting" | "upload";
    method?: "GET" | "POST";
    expectedStatus?: 200 | 202;
    headers?: Record<string, string>;
    body?: BodyInit;
    signal?: AbortSignal;
  }) {
    const response = await sendHttp(path, {
      method: config.method ?? "GET",
      signal: config.signal,
      cache: "no-store",
      ...(config.headers ? { headers: config.headers } : {}),
      ...(config.body !== undefined ? { body: config.body } : {}),
    }, options);
    const retry = response.headers.get("Retry-After");
    const retryTime = retry && /^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : retry ? Date.parse(retry) : NaN;
    const retryAt = Number.isFinite(retryTime) && retryTime > Date.now() ? retryTime : undefined;
    let body: unknown;
    try { body = await response.json(); }
    catch (error) {
      if (isAborted(error, config.signal)) throw new WorkspaceError("aborted", response.status);
      throw new WorkspaceError(response.ok ? "invalid-response" : "http", response.status, undefined, retryAt);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new WorkspaceError(response.ok ? "invalid-response" : "http", response.status, undefined, retryAt);
    const v = object(body);
    if ((config.envelope === "shared" || config.envelope === "upload") && v.successful === false && v.data === null) {
      const e = object(v.error);
      text(e.errorMessage);
      if (!Object.values(object(e.fieldErrors)).every(value => typeof value === "string")) throw invalid();
      throw new WorkspaceError("api", response.status, text(e.errorCode), retryAt);
    }
    if (config.envelope === "upload" && !response.ok && typeof v.message === "string") {
      const code = mapKongUploadError(response.status, v.message);
      if (code) throw new WorkspaceError("api", response.status, code, retryAt);
    }
    if (config.envelope === "reporting" && v.code === "error") {
      text(v.message);
      throw new WorkspaceError("api", response.status, v.reasonCode === undefined ? undefined : text(v.reasonCode), retryAt);
    }
    if (!response.ok) throw new WorkspaceError("http", response.status, undefined, retryAt);
    const expected = config.expectedStatus ?? 200;
    const isShared = config.envelope === "shared" || config.envelope === "upload";
    if (response.status !== expected || (isShared ? v.successful !== true || v.error !== null : v.code !== "success")) throw invalid();
    return v.data;
  }
  async function read(path: string, envelope: "shared" | "reporting", signal?: AbortSignal, tenantId?: string) {
    return request(path, { envelope, signal, ...(tenantId ? { headers: { "X-Tenant-Id": id(tenantId) } } : {}) });
  }
  return {
    // Dependency: tenant-course.v1.yaml + configured public routes in PRs #38/#40.
    async tenants(page: number, signal?: AbortSignal) {
      const v = object(await read(`/api/v1/tenants?page=${page}&limit=20`, "shared", signal));
      const tenants = unique(array(v.tenants, value => {
        const t = object(value);
        if (!["tenant_owner", "tenant_admin", "lecturer", "student"].includes(text(t.role)) || t.status !== "active") throw invalid();
        return { id: id(t.id), code: text(t.code), name: text(t.name), role: t.role as TenantSummary["role"] };
      }));
      const pagination = pageInfo(v.pagination, page);
      if (tenants.length > pagination.limit) throw invalid();
      return { tenants, pagination };
    },
    async courses(tenantId: string, page: number, signal?: AbortSignal) {
      const v = object(await read(`/api/v1/tenants/${id(tenantId)}/courses?page=${page}&limit=20`, "shared", signal));
      const courses: CourseSummary[] = unique(array(v.courses, value => {
        const c = object(value); match(id(c.tenantId), tenantId);
        if (!["active", "draft", "archived"].includes(text(c.status))) throw invalid();
        return { id: id(c.id), tenantId, code: text(c.code), name: text(c.name) };
      }));
      const pagination = pageInfo(v.pagination, page);
      if (courses.length > pagination.limit) throw invalid();
      return { courses, pagination };
    },
    async dashboard(scope: Scope, signal?: AbortSignal): Promise<Dashboard> {
      const query = new URLSearchParams({ recentLimit: "5", ...(scope.courseId ? { courseId: id(scope.courseId) } : {}) });
      const v = object(await read(`/api/v1/tenants/${id(scope.tenantId)}/dashboard?${query}`, "reporting", signal));
      match(id(v.tenantId), scope.tenantId);
      const documents = section(v.documents, value => {
        const d = object(value), b = object(d.byStatus);
        const byStatus = { pending: count(b.pending), processing: count(b.processing), completed: count(b.completed), failed: count(b.failed) };
        const total = count(d.total), recentDocuments = unique(array(d.recentDocuments, item => metadata(item, scope)));
        if (Object.values(byStatus).reduce((a, b) => a + b, 0) !== total || recentDocuments.length > Math.min(5, total)) throw invalid();
        return { total, byStatus, recentDocuments };
      });
      const feedback = section(v.feedback, value => {
        const f = object(value), total = count(f.total), positive = count(f.positive), negative = count(f.negative);
        if (positive + negative !== total || (total === 0 ? f.positiveRate !== null : typeof f.positiveRate !== "number" || Math.abs(f.positiveRate - positive / total) > 0.000001)) throw invalid();
        return { total, positive, negative, positiveRate: f.positiveRate as number | null };
      });
      const e = object(v.evaluation);
      if (e.available !== false || e.values !== null || bool(v.partial) !== (!documents.available || !feedback.available)) throw invalid();
      return { tenantId: scope.tenantId, asOf: instant(v.asOf), courses: count(v.courses), members: nullableCount(v.members),
        partial: bool(v.partial), documents, feedback, evaluation: { available: false, values: null } };
    },
    async documents(scope: Scope, filters: DocumentFilters, signal?: AbortSignal): Promise<DocumentPage> {
      if (filters.q.length > 100 || !Number.isInteger(filters.page) || filters.page < 1 || filters.page > 10000 || !Number.isInteger(filters.pageSize) || filters.pageSize < 1 || filters.pageSize > 100) throw invalid();
      const query = new URLSearchParams({ page: String(filters.page), pageSize: String(filters.pageSize) });
      if (filters.q) query.set("q", filters.q);
      if (filters.status) query.set("status", status(filters.status));
      if (scope.courseId) query.set("courseId", id(scope.courseId));
      const v = object(await read(`/api/v1/tenants/${id(scope.tenantId)}/documents?${query}`, "shared", signal, scope.tenantId));
      const items = unique(array(v.items, item => documentMetadata(item, scope)));
      const total = count(v.total), totalPages = count(v.totalPages), page = count(v.page, 1), pageSize = count(v.pageSize, 1);
      const hasNextPage = bool(v.hasNextPage), hasPreviousPage = bool(v.hasPreviousPage);
      if (page !== filters.page || pageSize !== filters.pageSize || totalPages !== Math.ceil(total / pageSize) || items.length > pageSize || items.length > total || hasNextPage !== (page < totalPages) || hasPreviousPage !== (total > 0 && page > 1)) throw invalid();
      return { items, total, totalPages, page, pageSize, hasNextPage, hasPreviousPage };
    },
    async detail(scope: Scope, ref: DocumentReference, signal?: AbortSignal) {
      match(ref.courseId, scope.courseId);
      return documentMetadata(await read(`/api/v1/courses/${id(ref.courseId)}/documents/${segment(ref.id)}`, "shared", signal, scope.tenantId), scope, ref);
    },
    async processing(scope: Scope, ref: DocumentReference, signal?: AbortSignal): Promise<ProcessingState> {
      match(ref.courseId, scope.courseId);
      const v = object(await read(`/api/v1/courses/${id(ref.courseId)}/documents/${segment(ref.id)}/processing`, "shared", signal, scope.tenantId));
      const document = documentMetadata(v.document, scope, ref);
      if (v.progress !== null || (v.pollAfterSeconds !== 0 && v.pollAfterSeconds !== 5)) throw invalid();
      const a = v.attempt === null ? null : object(v.attempt), d = v.dispatch === null ? null : object(v.dispatch);
      const e = d?.error === null || d === null ? null : object(d.error);
      return { document, progress: null, pollAfterSeconds: v.pollAfterSeconds,
        attempt: a && { attemptId: text(a.attemptId), status: text(a.status), stage: a.stage === null ? null : text(a.stage), leaseExpired: bool(a.leaseExpired) },
        dispatch: d && { status: text(d.status), error: e && { reasonCode: text(e.reasonCode), message: text(e.message) } },
        reprocess: reprocessAvailability(v.reprocess) };
    },
    async uploadCourseDocument(scope: Scope, targetCourseId: string, file: File, csrf: string, idempotencyKey: string, signal?: AbortSignal): Promise<UploadedCourseDocument> {
      const tenantId = id(scope.tenantId);
      const validCourseId = id(targetCourseId);
      if (!csrf.trim() || !idempotencyKey.trim() || idempotencyKey.length > 128) throw invalid();
      const form = new FormData();
      form.append("file", file);
      const data = await request(`/api/v1/courses/${validCourseId}/documents`, {
        envelope: "upload",
        method: "POST",
        expectedStatus: 202,
        headers: { "X-CSRF-Token": csrf, "Idempotency-Key": idempotencyKey },
        body: form,
        signal,
      });
      return uploadedDocument(data, tenantId, validCourseId);
    },
    async reprocessDocument(scope: Scope, ref: DocumentReference, csrf: string, idempotencyKey: string, signal?: AbortSignal): Promise<ProcessingAttemptDetail> {
      match(ref.courseId, scope.courseId);
      const tenantId = id(scope.tenantId);
      const validCourseId = id(ref.courseId);
      if (!csrf.trim() || !/^[A-Za-z0-9._:-]{1,128}$/.test(idempotencyKey)) throw invalid();
      const data = await request(`/api/v1/courses/${validCourseId}/documents/${segment(ref.id)}/reprocess`, {
        envelope: "shared",
        method: "POST",
        expectedStatus: 202,
        headers: {
          "X-Tenant-Id": tenantId,
          "X-CSRF-Token": csrf,
          "Idempotency-Key": idempotencyKey,
          "Content-Type": "application/json",
        },
        body: "{}",
        signal,
      });
      return attemptDetail(data);
    },
  };
}
export const workspaceApi = createWorkspaceApi();
