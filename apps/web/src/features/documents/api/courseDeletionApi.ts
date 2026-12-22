import { sendHttp, type HttpOptions } from "../../../shared/api/httpTransport";
import { instant, invalid, object, readWorkspaceResponse, text, WorkspaceError } from "../../workspace/api/workspaceRequest";

/** Course document deletion (contracts/openapi/document-operations.v1.yaml). */
export interface CourseDeletion {
  documentId: string;
  deletionId: string;
  status: "DELETING" | "DELETED";
  cleanupStatus: "PENDING" | "DONE";
  deletedAt: string;
}

const OBJECT_ID = /^[a-f0-9]{24}$/;
const DOCUMENT_ID = /^[A-Za-z0-9_-]{1,128}$/;
const DELETION_ID = /^del-[a-f0-9]{64}$/;

function decode(raw: unknown, documentId: string): CourseDeletion {
  const data = object(raw);
  const status = data.status, cleanupStatus = data.cleanupStatus;
  if (status !== "DELETING" && status !== "DELETED") throw invalid();
  if (cleanupStatus !== "PENDING" && cleanupStatus !== "DONE") throw invalid();
  const deletionId = text(data.deletionId);
  if (!DELETION_ID.test(deletionId) || text(data.documentId) !== documentId) throw invalid();
  return { documentId, deletionId, status, cleanupStatus, deletedAt: instant(data.deletedAt) };
}

function path(courseId: string, documentId: string) {
  if (!OBJECT_ID.test(courseId) || !DOCUMENT_ID.test(documentId)) throw new WorkspaceError("api", 400, "VALIDATION_FAILED");
  return `/api/v1/courses/${courseId}/documents/${documentId}`;
}

/** The service checks Origin and CSRF on both calls (DocumentVersionAuthorization.requireBrowser). */
function headers(tenantId: string, csrf: string) {
  if (!OBJECT_ID.test(tenantId)) throw new WorkspaceError("api", 400, "VALIDATION_FAILED");
  if (!csrf.trim() || csrf.length > 256 || /[\r\n]/.test(csrf)) throw new WorkspaceError("api", 403, "CSRF_INVALID");
  return { "X-Tenant-Id": tenantId, "X-CSRF-Token": csrf };
}

export interface CourseDeletionApi {
  remove(tenantId: string, courseId: string, documentId: string, csrf: string, signal?: AbortSignal): Promise<CourseDeletion>;
  progress(tenantId: string, courseId: string, documentId: string, csrf: string, signal?: AbortSignal): Promise<CourseDeletion>;
}

export function createCourseDeletionApi(options: HttpOptions = {}): CourseDeletionApi {
  return {
    /** 202 while cleanup runs, 200 when already deleted; a replay returns the same deletionId. No body. */
    async remove(tenantId, courseId, documentId, csrf, signal) {
      const response = await sendHttp(path(courseId, documentId), { method: "DELETE", cache: "no-store", signal, headers: headers(tenantId, csrf) }, options);
      return decode(await readWorkspaceResponse(response, "shared", signal, [200, 202]), documentId);
    },
    /**
     * Not used by the UI yet: Document requires an Origin header here, which browsers omit on
     * same-origin GET requests, so a browser call is refused with 403 CSRF_INVALID.
     */
    async progress(tenantId, courseId, documentId, csrf, signal) {
      const response = await sendHttp(`${path(courseId, documentId)}/deletion`, { method: "GET", cache: "no-store", signal, headers: headers(tenantId, csrf) }, options);
      return decode(await readWorkspaceResponse(response, "shared", signal), documentId);
    },
  };
}

export const courseDeletionApi = createCourseDeletionApi();
