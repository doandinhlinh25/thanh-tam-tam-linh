import { now, tenantId } from "./workspaceFixtures";

// Synthetic DTOs matching personal-documents.v1.yaml. Never imported by production code.
export const personalRoot = "/api/v1/personal-documents";
export const pdfBytes = "%PDF-1234";
export const pdf = {
  id: "177b0254-960d-4cc3-9471-800223962441", accessScope: "PERSONAL", tenantId, courseId: null,
  name: "Ghi chú.pdf", fileName: "Ghi chú.pdf", byteSize: pdfBytes.length, format: "PDF", contentType: "application/pdf",
  status: "UPLOADED", uiStatus: "pending", pageCount: null, chunkCount: null, error: null,
  createdAt: now, updatedAt: now, uploadedAt: now,
} as const;
export function personalPage(items: unknown[] = [pdf], page = 1, total = items.length) {
  const totalPages = Math.ceil(total / 20);
  return { items, page, pageSize: 20, total, totalPages, hasNextPage: page < totalPages, hasPreviousPage: total > 0 && page > 1 };
}
export const workerOff = {
  document: pdf, stage: "dispatch_pending", progress: null, processingAvailable: false, reasonCode: "WORKER_NOT_READY",
  pollAfterSeconds: 0, queuedAt: null, startedAt: null, heartbeatAt: null, finishedAt: null,
  leaseUntil: null, leaseExpired: false, dispatch: { status: "PENDING", failures: 0 },
};
export const deleting = { id: pdf.id, status: "DELETING", cleanupPending: true, deletedAt: now, cleanup: null };
export const deleted = { ...deleting, status: "DELETED", cleanupPending: false, cleanup: { status: "DONE", failures: 0, nextRetryAt: null } };
