import { sendHttp, type HttpOptions } from "../../../shared/api/httpTransport";
import {
  array,
  bool,
  count,
  id,
  invalid,
  match,
  nullableCount,
  nullableInstant,
  object,
  readWorkspaceResponse,
  text,
  WorkspaceError,
} from "../../workspace/api/workspaceRequest";
import { IDEMPOTENCY_KEY_RE, validatePdfMetadata } from "../model/validation";
import type {
  DocumentVersion,
  DocumentVersionPage,
  OperationState,
  PurgeVersionInput,
  ReplaceVersionInput,
  RestoreVersionInput,
  VersionOperationReceipt,
  VersionScope,
  VersionState,
} from "./documentVersionsApi.types";

const DOCUMENT_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const OPERATION_ID_RE = /^vop-[a-f0-9]{64}$/;
const MAX_INT32 = 2147483647;
const MAX_REPLACE_EXPECTED = 2147483646;
const VERSION_STATES: readonly VersionState[] = ["CURRENT", "RETAINED", "PURGING", "PURGED"];
const OPERATION_STATES: readonly OperationState[] = ["UPLOADING", "ACCEPTED", "ABORTED"];

function assertDocumentId(value: string): string {
  if (!DOCUMENT_ID_RE.test(value)) throw invalid();
  return value;
}

function assertOperationId(value: string): string {
  if (!OPERATION_ID_RE.test(value)) throw invalid();
  return value;
}

function assertVersionNumber(value: number, max = MAX_INT32): number {
  if (!Number.isSafeInteger(value) || value < 1 || value > max) throw invalid();
  return value;
}

function assertIdempotencyKey(value: string): string {
  if (!IDEMPOTENCY_KEY_RE.test(value)) throw invalid();
  return value;
}

function nullableText(value: unknown): string | null {
  return value === null ? null : text(value);
}

function nullablePositiveInt(value: unknown): number | null {
  if (value === null) return null;
  const n = count(value, 1);
  if (n > MAX_INT32) throw invalid();
  return n;
}

function versionState(value: unknown): VersionState {
  const s = text(value);
  if (!VERSION_STATES.includes(s as VersionState)) throw invalid();
  return s as VersionState;
}

function operationState(value: unknown): OperationState {
  const s = text(value);
  if (!OPERATION_STATES.includes(s as OperationState)) throw invalid();
  return s as OperationState;
}

function decodeVersion(raw: unknown): DocumentVersion {
  const v = object(raw);
  const documentVersion = assertVersionNumber(count(v.documentVersion, 1));
  const state = versionState(v.state);
  const current = bool(v.current);
  if ((state === "CURRENT") !== current) throw invalid();
  return {
    documentVersion,
    fileName: nullableText(v.fileName),
    byteSize: nullableCount(v.byteSize),
    status: nullableText(v.status),
    pageCount: nullableCount(v.pageCount),
    chunkCount: nullableCount(v.chunkCount),
    restoredFrom: nullablePositiveInt(v.restoredFrom),
    state,
    current,
    createdAt: nullableInstant(v.createdAt),
    archivedAt: nullableInstant(v.archivedAt),
    finishedAt: nullableInstant(v.finishedAt),
    restorable: bool(v.restorable),
    cleanupPending: bool(v.cleanupPending),
  };
}

function decodeVersionPage(raw: unknown, expectedDocumentId: string): DocumentVersionPage {
  const v = object(raw);
  const documentId = text(v.documentId);
  match(documentId, expectedDocumentId);
  return {
    documentId,
    currentVersion: assertVersionNumber(count(v.currentVersion, 1)),
    items: array(v.items, decodeVersion),
    page: count(v.page, 1),
    pageSize: count(v.pageSize, 1),
    total: count(v.total, 0),
    totalPages: count(v.totalPages, 0),
  };
}

function decodeReceipt(raw: unknown): VersionOperationReceipt {
  const v = object(raw);
  const opId = assertOperationId(text(v.operationId));
  return {
    operationId: opId,
    state: operationState(v.state),
    acceptedVersion: nullablePositiveInt(v.acceptedVersion),
    currentVersion: assertVersionNumber(count(v.currentVersion, 1)),
    isCurrent: bool(v.isCurrent),
    attemptId: nullableText(v.attemptId),
    jobId: nullableText(v.jobId),
  };
}

function versionsBasePath(scope: VersionScope): string {
  const courseId = id(scope.courseId);
  const documentId = assertDocumentId(scope.documentId);
  return `/api/v1/courses/${courseId}/documents/${documentId}/versions`;
}

export function createDocumentVersionsApi(options: HttpOptions = {}) {
  const deadlines = new Map<string, number>();

  async function send(
    tenantId: string,
    path: string,
    init: {
      method: "GET" | "POST";
      signal?: AbortSignal;
      csrf?: string;
      idempotencyKey?: string;
      jsonBody?: Record<string, unknown>;
      formData?: FormData;
      expectedStatus: readonly number[];
    },
  ): Promise<unknown> {
    const normalizedTenantId = id(tenantId);
    const headers: Record<string, string> = { "X-Tenant-Id": normalizedTenantId };
    const reqInit: RequestInit = {
      method: init.method,
      headers,
      signal: init.signal,
      cache: "no-store",
    };

    if (init.method === "POST") {
      if (!init.csrf || !init.csrf.trim()) throw invalid();
      headers["X-CSRF-Token"] = init.csrf;
      if (init.idempotencyKey !== undefined) {
        headers["Idempotency-Key"] = assertIdempotencyKey(init.idempotencyKey);
      }
      if (init.jsonBody !== undefined) {
        headers["Content-Type"] = "application/json";
        reqInit.body = JSON.stringify(init.jsonBody);
      } else if (init.formData !== undefined) {
        reqInit.body = init.formData;
      }
    }

    const opKey = `${normalizedTenantId}:${init.method}:${path.split("?")[0]}`;
    const deadline = deadlines.get(opKey);
    if (deadline && deadline > Date.now()) {
      throw new WorkspaceError("http", 429, undefined, deadline);
    }
    deadlines.delete(opKey);

    const response = await sendHttp(path, reqInit, options);
    const mime = response.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
    if (response.ok && mime !== "application/json") {
      throw invalid();
    }

    try {
      return await readWorkspaceResponse(response, "shared", init.signal, init.expectedStatus);
    } catch (error) {
      if (error instanceof WorkspaceError && error.status === 429 && error.retryAt) {
        deadlines.set(opKey, error.retryAt);
      }
      throw error;
    }
  }

  return {
    async list(
      scope: VersionScope,
      page = 1,
      pageSize = 20,
      signal?: AbortSignal,
    ): Promise<DocumentVersionPage> {
      if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw invalid();
      if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) throw invalid();
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      const data = await send(scope.tenantId, `${versionsBasePath(scope)}?${params.toString()}`, {
        method: "GET",
        signal,
        expectedStatus: [200],
      });
      return decodeVersionPage(data, scope.documentId);
    },

    async detail(
      scope: VersionScope,
      version: number,
      signal?: AbortSignal,
    ): Promise<DocumentVersion> {
      const v = assertVersionNumber(version);
      const data = await send(scope.tenantId, `${versionsBasePath(scope)}/${v}`, {
        method: "GET",
        signal,
        expectedStatus: [200],
      });
      const decoded = decodeVersion(data);
      if (decoded.documentVersion !== v) throw invalid();
      return decoded;
    },

    async operation(
      scope: VersionScope,
      operationId: string,
      signal?: AbortSignal,
    ): Promise<VersionOperationReceipt> {
      const opId = assertOperationId(operationId);
      const data = await send(scope.tenantId, `${versionsBasePath(scope)}/operations/${opId}`, {
        method: "GET",
        signal,
        expectedStatus: [200],
      });
      const decoded = decodeReceipt(data);
      match(decoded.operationId, opId);
      return decoded;
    },

    async replace(
      scope: VersionScope,
      input: ReplaceVersionInput,
      csrf: string,
      signal?: AbortSignal,
    ): Promise<VersionOperationReceipt> {
      if (validatePdfMetadata(input.file)) throw invalid();
      const expectedVersion = assertVersionNumber(input.expectedVersion, MAX_REPLACE_EXPECTED);
      const idempotencyKey = assertIdempotencyKey(input.idempotencyKey);
      const formData = new FormData();
      formData.append("file", input.file);
      formData.append("expectedVersion", String(expectedVersion));
      const data = await send(scope.tenantId, versionsBasePath(scope), {
        method: "POST",
        signal,
        csrf,
        idempotencyKey,
        formData,
        expectedStatus: [202],
      });
      return decodeReceipt(data);
    },

    async restore(
      scope: VersionScope,
      input: RestoreVersionInput,
      csrf: string,
      signal?: AbortSignal,
    ): Promise<VersionOperationReceipt> {
      const version = assertVersionNumber(input.version);
      const expectedVersion = assertVersionNumber(input.expectedVersion);
      const idempotencyKey = assertIdempotencyKey(input.idempotencyKey);
      const data = await send(scope.tenantId, `${versionsBasePath(scope)}/${version}/restore`, {
        method: "POST",
        signal,
        csrf,
        idempotencyKey,
        jsonBody: { expectedVersion },
        expectedStatus: [202],
      });
      return decodeReceipt(data);
    },

    async purge(
      scope: VersionScope,
      input: PurgeVersionInput,
      csrf: string,
      signal?: AbortSignal,
    ): Promise<DocumentVersion> {
      const version = assertVersionNumber(input.version);
      const expectedVersion = assertVersionNumber(input.expectedVersion);
      // Contract: Purge is an idempotent resource transition and MUST NOT send Idempotency-Key.
      const data = await send(scope.tenantId, `${versionsBasePath(scope)}/${version}/purge`, {
        method: "POST",
        signal,
        csrf,
        jsonBody: { expectedVersion },
        expectedStatus: [202],
      });
      const decoded = decodeVersion(data);
      if (decoded.documentVersion !== version) throw invalid();
      return decoded;
    },
  };
}

export const documentVersionsApi = createDocumentVersionsApi();
export type DocumentVersionsApi = ReturnType<typeof createDocumentVersionsApi>;
