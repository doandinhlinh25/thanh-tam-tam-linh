import type { HttpOptions } from "../../../shared/api/httpTransport";
import type { CourseSummary, Dashboard, DocumentFilters, DocumentMetadata, DocumentPage, DocumentReference, DocumentSummary, PageInfo, ProcessingState, Scope, Section, TenantSummary } from "./workspaceApi.types";
import { array, bool, count, id, instant, invalid, match, nullableCount, nullableInstant, object, segment, text, unique, WorkspaceError, workspaceRequest } from "./workspaceRequest";

export { WorkspaceError };
const statuses = ["pending", "processing", "completed", "failed"] as const;
const status = (v: unknown) => { if (!statuses.includes(v as typeof statuses[number])) throw invalid(); return v as typeof statuses[number]; };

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
  const read = (path: string, envelope: "shared" | "reporting", signal?: AbortSignal, tenantId?: string) =>
    workspaceRequest(options, path, envelope, signal, tenantId);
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
        dispatch: d && { status: text(d.status), error: e && { reasonCode: text(e.reasonCode), message: text(e.message) } } };
    },
  };
}
export const workspaceApi = createWorkspaceApi();
