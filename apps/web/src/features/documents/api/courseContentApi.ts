import { sendHttp, type HttpOptions } from "../../../shared/api/httpTransport";
import { invalid, readWorkspaceResponse, WorkspaceError } from "../../workspace/api/workspaceRequest";

const OBJECT_ID = /^[a-f0-9]{24}$/;
const DOCUMENT_ID = /^[A-Za-z0-9_-]{1,128}$/;

export interface CourseContentApi {
  content(tenantId: string, courseId: string, documentId: string, byteSize: number, signal?: AbortSignal): Promise<Blob>;
}

/** Original course PDF (contracts/openapi/document-operations.v1.yaml). The tenant header rules out a plain link. */
export function createCourseContentApi(options: HttpOptions = {}): CourseContentApi {
  return {
    async content(tenantId, courseId, documentId, byteSize, signal) {
      if (!OBJECT_ID.test(tenantId) || !OBJECT_ID.test(courseId) || !DOCUMENT_ID.test(documentId)) throw new WorkspaceError("api", 400, "VALIDATION_FAILED");
      const response = await sendHttp(`/api/v1/courses/${courseId}/documents/${documentId}/content`,
        { method: "GET", cache: "no-store", signal, headers: { "X-Tenant-Id": tenantId } }, options);
      if (!response.ok) {
        await readWorkspaceResponse(response, "shared", signal);
        throw new WorkspaceError("http", response.status);
      }
      if (response.status !== 200 || !response.headers.get("Content-Type")?.startsWith("application/pdf")) throw invalid();
      const bytes = await response.arrayBuffer();
      // The bytes must be the version shown in the panel; anything else is not offered to the user.
      if (bytes.byteLength !== byteSize || String.fromCharCode(...new Uint8Array(bytes, 0, Math.min(5, bytes.byteLength))) !== "%PDF-") throw invalid();
      return new Blob([bytes], { type: "application/pdf" });
    },
  };
}

export const courseContentApi = createCourseContentApi();
