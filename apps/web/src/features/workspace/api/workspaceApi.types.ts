import type { DocumentStatus } from "../../../shared/domain/types";

export interface TenantSummary {
  id: string; code: string; name: string;
  role: "tenant_owner" | "tenant_admin" | "lecturer" | "student";
}
export interface CourseSummary { id: string; tenantId: string; code: string; name: string }
export interface Scope { userId: string; tenantId: string; courseId?: string }
export interface PageInfo { page: number; limit: number; total: number; totalPages: number }
export interface DocumentReference { id: string; courseId: string }
export interface DocumentSummary extends DocumentReference {
  tenantId: string; fileName: string; byteSize: number; documentVersion: number;
  pageCount: number | null; chunkCount: number | null;
  rawStatus: string | null; uiStatus: DocumentStatus;
  createdAt: string | null; updatedAt: string | null; finishedAt: string | null;
  excerptAvailable: boolean;
}
export interface DocumentFailure { reasonCode: string; message: string; retryable: boolean }
export interface DocumentMetadata extends DocumentSummary { error: DocumentFailure | null; extractedText: string | null }
export interface DocumentPage {
  items: DocumentMetadata[]; total: number; page: number; pageSize: number;
  totalPages: number; hasNextPage: boolean; hasPreviousPage: boolean;
}
export interface DocumentFilters { q: string; status: DocumentStatus | ""; page: number; pageSize: number }
export type RawDocumentStatus = "UPLOADED" | "QUEUED" | "PROCESSING" | "READY" | "FAILED" | "DELETING" | "DELETED";
export interface ReprocessAvailability {
  enabled: boolean;
  stateEligible: boolean;
  reasonCode: "FEATURE_DISABLED" | "REPROCESS_NOT_ALLOWED" | null;
}
export interface UploadedCourseDocument {
  documentId: string; tenantId: string; courseId: string; fileName: string;
  status: RawDocumentStatus; documentVersion: number; pageCount: number | null;
  failureCode: string | null; createdAt: string; updatedAt: string;
}
export interface ProcessingAttemptDetail {
  attemptId: string; jobId: string; status: string; stage: string | null;
  documentVersion: number; createdAt: string | null; startedAt: string | null;
  finishedAt: string | null; heartbeatAt: string | null; queuedAt: string | null;
  leaseExpiresAt: string | null; leaseExpired: boolean;
  error: DocumentFailure | null; pageCount: number | null; chunkCount: number | null;
}
export interface ProcessingState {
  document: DocumentMetadata; progress: null; pollAfterSeconds: 0 | 5;
  attempt: { attemptId: string; status: string; stage: string | null; leaseExpired: boolean } | null;
  dispatch: { status: string; error: { reasonCode: string; message: string } | null } | null;
  reprocess: ReprocessAvailability;
}
export type Section<T> = { available: true; values: T; asOf?: string } | { available: false; values: null };
export interface Dashboard {
  tenantId: string; asOf: string; courses: number; members: number | null; partial: boolean;
  documents: Section<{ total: number; byStatus: Record<DocumentStatus, number>; recentDocuments: DocumentSummary[] }>;
  feedback: Section<{ total: number; positive: number; negative: number; positiveRate: number | null }>;
  evaluation: { available: false; values: null };
}
export interface StorageUsage {
  tenantId: string;
  limitBytes: number;
  usedBytes: number;
  reservedBytes: number;
  allocatedBytes: number;
  remainingBytes: number;
  fileCount: number;
  overQuota: boolean;
  accountingScope: "original_source_files";
  asOf: string;
}
