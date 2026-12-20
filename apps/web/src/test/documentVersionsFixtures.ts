import type {
  DocumentVersion,
  DocumentVersionPage,
  VersionOperationReceipt,
  VersionScope,
} from "../features/documentVersions/api/documentVersionsApi.types";

export const versionScopeFixture: VersionScope = {
  userId: "507f1f77bcf86cd799439011",
  tenantId: "507f1f77bcf86cd799439012",
  courseId: "507f1f77bcf86cd799439013",
  documentId: "doc-guide-01",
};

export const validOperationIdFixture = `vop-${"a".repeat(64)}`;

export const currentVersionFixture: DocumentVersion = {
  documentVersion: 3,
  fileName: "giao-trinh-v3.pdf",
  byteSize: 204800,
  status: "COMPLETED",
  pageCount: 24,
  chunkCount: 48,
  restoredFrom: null,
  state: "CURRENT",
  current: true,
  createdAt: "2026-12-20T09:00:00.000Z",
  archivedAt: null,
  finishedAt: "2026-12-20T09:01:00.000Z",
  restorable: false,
  cleanupPending: false,
};

export const retainedVersionFixture: DocumentVersion = {
  documentVersion: 2,
  fileName: "giao-trinh-v2.pdf",
  byteSize: 184320,
  status: "COMPLETED",
  pageCount: 22,
  chunkCount: 44,
  restoredFrom: null,
  state: "RETAINED",
  current: false,
  createdAt: "2026-12-18T08:00:00.000Z",
  archivedAt: "2026-12-20T09:00:00.000Z",
  finishedAt: "2026-12-18T08:01:00.000Z",
  restorable: true,
  cleanupPending: false,
};

export const purgedVersionFixture: DocumentVersion = {
  documentVersion: 1,
  fileName: "giao-trinh-v1.pdf",
  byteSize: 150000,
  status: "COMPLETED",
  pageCount: 18,
  chunkCount: 32,
  restoredFrom: null,
  state: "PURGED",
  current: false,
  createdAt: "2026-12-10T07:00:00.000Z",
  archivedAt: "2026-12-18T08:00:00.000Z",
  finishedAt: "2026-12-10T07:01:00.000Z",
  restorable: false,
  cleanupPending: false,
};

export const purgingVersionFixture: DocumentVersion = {
  ...retainedVersionFixture,
  state: "PURGING",
  restorable: false,
  cleanupPending: true,
};

export const versionPageFixture: DocumentVersionPage = {
  documentId: versionScopeFixture.documentId,
  currentVersion: 3,
  items: [currentVersionFixture, retainedVersionFixture, purgedVersionFixture],
  page: 1,
  pageSize: 20,
  total: 3,
  totalPages: 1,
};

export const uploadingReceiptFixture: VersionOperationReceipt = {
  operationId: validOperationIdFixture,
  state: "UPLOADING",
  acceptedVersion: null,
  currentVersion: 3,
  isCurrent: false,
  attemptId: null,
  jobId: null,
};

export const acceptedReceiptFixture: VersionOperationReceipt = {
  operationId: validOperationIdFixture,
  state: "ACCEPTED",
  acceptedVersion: 4,
  currentVersion: 4,
  isCurrent: true,
  attemptId: null,
  jobId: "job-version-4",
};

export const abortedReceiptFixture: VersionOperationReceipt = {
  operationId: validOperationIdFixture,
  state: "ABORTED",
  acceptedVersion: null,
  currentVersion: 3,
  isCurrent: false,
  attemptId: null,
  jobId: null,
};

export function sharedSuccess<T>(data: T, status = 200) {
  return new Response(JSON.stringify({ successful: true, data, error: null }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export function sharedError(
  status: number,
  errorCode: string,
  errorMessage = "Lỗi kiểm thử",
  fieldErrors: Record<string, string> = {},
  extraHeaders: Record<string, string> = {},
) {
  return new Response(
    JSON.stringify({
      successful: false,
      data: null,
      error: { errorCode, errorMessage, fieldErrors },
    }),
    {
      status,
      headers: { "Content-Type": "application/json", ...extraHeaders },
    },
  );
}

export function makePdfFile(name = "new-version.pdf", body = "%PDF-1.7\n1 0 obj\n<<>>\nendobj\n"): File {
  return new File([body], name, { type: "application/pdf", lastModified: 1700000000000 });
}
