import type { DocumentStatus } from "../../../shared/domain/types";
import { array, bool, count, id, invalid, match, nullableCount, nullableInstant, object, text, unique } from "../../workspace/api/workspaceRequest";

export const mediaTypes = {
  PDF: "application/pdf",
  DOCX: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
} as const;
export const maxBytes = 20 * 1024 * 1024;
export const pageSize = 20;
export type Filters = { page: number; q: string; status: DocumentStatus | ""; courseId?: string };
const states = {
  UPLOADING: "pending", UPLOADED: "pending", QUEUED: "pending", PROCESSING: "processing",
  FAILED_UPLOAD: "failed", FAILED: "failed", COMPLETED: "completed",
} as const;

export function uuid(value: unknown) {
  const key = text(value);
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(key)) throw invalid();
  return key;
}

export function decodeDocument(value: unknown, tenantId: string, expectedId?: string) {
  const v = object(value);
  match(text(v.accessScope), "PERSONAL");
  match(id(v.tenantId), tenantId);
  const documentId = uuid(v.id);
  match(documentId, expectedId);
  const courseId = v.courseId === null ? null : id(v.courseId);
  const status = text(v.status);
  if (!Object.hasOwn(states, status)) throw invalid();
  const uiStatus = states[status as keyof typeof states];
  match(text(v.uiStatus), uiStatus);
  const format = v.format;
  if (format !== "PDF" && format !== "DOCX") throw invalid();
  const contentType = mediaTypes[format];
  match(text(v.contentType), contentType);
  const fileName = text(v.fileName), byteSize = count(v.byteSize, 1);
  if (!fileName.trim() || fileName.length > 512 || /[\x00-\x1f\x7f-\x9f]/.test(fileName) || byteSize > maxBytes) throw invalid();
  text(v.name);
  if (v.error !== null) {
    const issue = object(v.error);
    text(issue.reasonCode); text(issue.message);
  }
  return {
    id: documentId, tenantId, courseId, fileName, byteSize, format, contentType, status, uiStatus,
    pageCount: v.pageCount === null ? null : count(v.pageCount, 1), chunkCount: nullableCount(v.chunkCount),
    createdAt: nullableInstant(v.createdAt), uploadedAt: nullableInstant(v.uploadedAt), updatedAt: nullableInstant(v.updatedAt),
  } as const;
}
export type PersonalDocument = ReturnType<typeof decodeDocument>;

export function decodePage(value: unknown, tenantId: string, filters: Filters) {
  const v = object(value), total = count(v.total), totalPages = count(v.totalPages), page = count(v.page, 1);
  const items = unique(array(v.items, item => {
    const doc = decodeDocument(item, tenantId);
    if ((filters.status && filters.status !== doc.uiStatus) || (filters.courseId && doc.courseId !== filters.courseId)) throw invalid();
    return doc;
  }));
  if (page !== filters.page || v.pageSize !== pageSize || totalPages !== Math.ceil(total / pageSize) ||
      items.length > Math.min(total, pageSize) || v.hasNextPage !== (page < totalPages) ||
      v.hasPreviousPage !== (total > 0 && page > 1)) throw invalid();
  return { items, total, totalPages, page };
}

export function decodeProcessing(value: unknown, tenantId: string, documentId: string) {
  const v = object(value), document = decodeDocument(v.document, tenantId, documentId);
  if (v.progress !== null || (v.pollAfterSeconds !== 0 && v.pollAfterSeconds !== 5) ||
      (v.reasonCode !== null && v.reasonCode !== "WORKER_NOT_READY")) throw invalid();
  const dispatch = v.dispatch === null ? null : object(v.dispatch);
  if (dispatch) count(dispatch.failures);
  for (const key of ["queuedAt", "startedAt", "heartbeatAt", "finishedAt", "leaseUntil"]) nullableInstant(v[key]);
  return { document, stage: text(v.stage), processingAvailable: bool(v.processingAvailable),
    reasonCode: v.reasonCode, pollAfterSeconds: v.pollAfterSeconds, leaseExpired: bool(v.leaseExpired),
    blocked: dispatch !== null && text(dispatch.status) === "BLOCKED" } as const;
}
export type Processing = ReturnType<typeof decodeProcessing>;

export function decodeDeletion(value: unknown, documentId: string, writeStatus?: number) {
  const v = object(value), pending = bool(v.cleanupPending);
  match(uuid(v.id), documentId);
  if (v.status !== (pending ? "DELETING" : "DELETED") ||
      (writeStatus !== undefined && writeStatus !== (pending ? 202 : 200))) throw invalid();
  nullableInstant(v.deletedAt);
  const cleanup = v.cleanup === null ? null : object(v.cleanup);
  if (cleanup) {
    const status = text(cleanup.status);
    if (pending ? status !== "PENDING" && status !== "BLOCKED" : status !== "DONE") throw invalid();
    count(cleanup.failures);
  }
  return { pending, blocked: cleanup?.status === "BLOCKED", nextRetryAt: cleanup && nullableInstant(cleanup.nextRetryAt) };
}
export type Deletion = ReturnType<typeof decodeDeletion>;
