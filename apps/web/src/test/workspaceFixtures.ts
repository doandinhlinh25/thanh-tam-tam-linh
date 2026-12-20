import type { Dashboard, DocumentMetadata, ProcessingAttemptDetail, ProcessingState, StorageUsage, UploadedCourseDocument } from "../features/workspace/api/workspaceApi.types";

// Synthetic fixtures, shaped by dashboard/document-operations and the PR 2A
// tenant-course contract. No fixture is a fallback for production reads.
export const tenantId = "507f1f77bcf86cd799439011";
export const secondTenantId = "507f1f77bcf86cd799439012";
export const courseId = "507f1f77bcf86cd799439021";
export const now = "2026-12-12T08:00:00.000Z";
export const tenant = { id: tenantId, code: "TT", name: "Tổ chức thử", description: "", status: "active", role: "tenant_admin", createdAt: now, updatedAt: now };
export const course = { id: courseId, tenantId, code: "CS01", name: "Nhập môn", description: "", status: "active", createdAt: now, updatedAt: now };
export const document: DocumentMetadata = {
  id: "177b0254-960d-4cc3-9471-800223962441", tenantId, courseId, fileName: "Giáo trình.pdf", byteSize: 2048, documentVersion: 1,
  pageCount: null, chunkCount: null, rawStatus: "QUEUED", uiStatus: "pending", createdAt: now, updatedAt: now, finishedAt: null,
  error: null, extractedText: null, excerptAvailable: false,
};
export const completed: DocumentMetadata = { ...document, rawStatus: "COMPLETED", uiStatus: "completed", pageCount: 3, chunkCount: 0, finishedAt: now, excerptAvailable: true, extractedText: "Nội dung đã xử lý. <script>window.pwned = true</script>" };
export const failedRetryable: DocumentMetadata = {
  ...document, rawStatus: "FAILED", uiStatus: "failed", finishedAt: now,
  error: { reasonCode: "EXTRACTION_FAILED", message: "Trích xuất văn bản tạm thời thất bại.", retryable: true },
};
export const uploadedCourseDocument: UploadedCourseDocument = {
  documentId: "288c1365-071e-5dd4-a582-911334073552", tenantId, courseId, fileName: "Bài giảng 02.pdf",
  status: "QUEUED", documentVersion: 1, pageCount: null, failureCode: null, createdAt: now, updatedAt: now,
};
export const reprocessAttempt: ProcessingAttemptDetail = {
  attemptId: "att-02", jobId: "ingest:177b0254-960d-4cc3-9471-800223962441:v1",
  status: "QUEUED", stage: null, documentVersion: 1, createdAt: now, startedAt: null,
  finishedAt: null, heartbeatAt: null, queuedAt: now, leaseExpiresAt: null,
  leaseExpired: false, error: null, pageCount: null, chunkCount: null,
};
export const processing: ProcessingState & { job: null } = { document, progress: null, pollAfterSeconds: 5, attempt: null, dispatch: null, job: null, reprocess: { enabled: false, stateEligible: false, reasonCode: "FEATURE_DISABLED" } };
export const failedRetryableProcessing: ProcessingState & { job: null } = {
  document: failedRetryable, progress: null, pollAfterSeconds: 0, attempt: null, dispatch: null, job: null,
  reprocess: { enabled: true, stateEligible: true, reasonCode: null },
};
const { error: _error, extractedText: _excerpt, ...summary } = document;
export const dashboard: Dashboard = { tenantId, asOf: now, courses: 1, members: null, documents: { available: true, values: { total: 1, byStatus: { pending: 1, processing: 0, completed: 0, failed: 0 }, recentDocuments: [summary] } }, feedback: { available: false, values: null }, evaluation: { available: false, values: null }, partial: true };
export const shared = (data: unknown) => ({ successful: true, data, error: null });
export const failure = (errorCode: string) => ({ successful: false, data: null, error: { errorCode, errorMessage: "Synthetic upstream message", fieldErrors: {} } });
export const pageOf = (items: DocumentMetadata[] = [document], page = 1, total = items.length) => ({ items, page, pageSize: 20, total, totalPages: Math.ceil(total / 20), hasPreviousPage: total > 0 && page > 1, hasNextPage: page < Math.ceil(total / 20) });
export const tenantPage = (tenants: unknown[] = [tenant]) => ({ tenants, pagination: { page: 1, limit: 20, total: tenants.length, totalPages: Math.ceil(tenants.length / 20) } });
export const coursePage = (courses: unknown[] = [course]) => ({ courses, pagination: { page: 1, limit: 20, total: courses.length, totalPages: Math.ceil(courses.length / 20) } });

// Synthetic fixtures shaped by PR #44 contracts/openapi/storage-quota.v1.yaml.
export const storageUsage: StorageUsage = {
  tenantId,
  limitBytes: 524_288_000, // 500 MiB
  usedBytes: 10_485_760, // 10 MiB
  reservedBytes: 2_097_152, // 2 MiB
  allocatedBytes: 12_582_912, // 12 MiB
  remainingBytes: 511_705_088, // 488 MiB
  fileCount: 3,
  overQuota: false,
  accountingScope: "original_source_files",
  asOf: now,
};
export const storageUsageWarning: StorageUsage = {
  ...storageUsage,
  usedBytes: 419_430_400, // 400 MiB
  reservedBytes: 20_971_520, // 20 MiB
  allocatedBytes: 440_401_920, // 420 MiB (84%)
  remainingBytes: 83_886_080, // 80 MiB
  fileCount: 18,
  overQuota: false,
};
export const storageUsageOverQuota: StorageUsage = {
  ...storageUsage,
  usedBytes: 629_145_600, // 600 MiB
  reservedBytes: 0,
  allocatedBytes: 629_145_600,
  remainingBytes: 0,
  fileCount: 24,
  overQuota: true,
};
export const storageUsageEmpty: StorageUsage = {
  ...storageUsage,
  usedBytes: 0,
  reservedBytes: 0,
  allocatedBytes: 0,
  remainingBytes: 524_288_000,
  fileCount: 0,
  overQuota: false,
};
export const storageUsageLarge3Gb: StorageUsage = {
  ...storageUsage,
  limitBytes: 5_368_709_120, // 5 GiB
  usedBytes: 3_221_225_472, // 3 GiB
  reservedBytes: 0,
  allocatedBytes: 3_221_225_472,
  remainingBytes: 2_147_483_648, // 2 GiB
  fileCount: 42,
  overQuota: false,
};
