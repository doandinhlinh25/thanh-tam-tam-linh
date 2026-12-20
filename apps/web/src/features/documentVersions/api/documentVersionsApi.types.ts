export type VersionState = "CURRENT" | "RETAINED" | "PURGING" | "PURGED";
export type OperationState = "UPLOADING" | "ACCEPTED" | "ABORTED";

export interface VersionScope {
  userId: string;
  tenantId: string;
  courseId: string;
  documentId: string;
}

export interface DocumentVersion {
  documentVersion: number;
  fileName: string | null;
  byteSize: number | null;
  status: string | null;
  pageCount: number | null;
  chunkCount: number | null;
  restoredFrom: number | null;
  state: VersionState;
  current: boolean;
  createdAt: string | null;
  archivedAt: string | null;
  finishedAt: string | null;
  restorable: boolean;
  cleanupPending: boolean;
}

export interface DocumentVersionPage {
  documentId: string;
  currentVersion: number;
  items: DocumentVersion[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface VersionOperationReceipt {
  operationId: string;
  state: OperationState;
  acceptedVersion: number | null;
  currentVersion: number;
  isCurrent: boolean;
  attemptId: string | null;
  jobId: string | null;
}

export interface ReplaceVersionInput {
  file: File;
  expectedVersion: number;
  idempotencyKey: string;
}

export interface RestoreVersionInput {
  version: number;
  expectedVersion: number;
  idempotencyKey: string;
}

export interface PurgeVersionInput {
  version: number;
  expectedVersion: number;
}
