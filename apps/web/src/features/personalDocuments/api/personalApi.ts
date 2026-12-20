import { sendHttp, type HttpOptions } from "../../../shared/api/httpTransport";
import { id, invalid, readWorkspaceResponse, WorkspaceError } from "../../workspace/api/workspaceRequest";
import { fileProblem, originalAvailable } from "../model/files";
import { decodeDeletion, decodeDocument, decodePage, decodeProcessing, pageSize, uuid, type Filters, type PersonalDocument } from "./personalDocument";

const root = "/api/v1/personal-documents";
export type Upload = { file: File; courseId?: string; key: string };
type Write = { csrf: string; upload?: Upload };

/** Created per verified account and tenant. Only the library's own requests share cooldowns. */
export function createPersonalApi(tenantId: string, options: HttpOptions = {}, onDenied?: (error: WorkspaceError) => void) {
  const deadlines = new Map<string, number>();
  async function request(path: string, signal: AbortSignal, write?: Write, binary = false) {
    const headers: Record<string, string> = { "X-Tenant-Id": id(tenantId) };
    const init: RequestInit = { signal, headers, cache: "no-store", method: "GET" };
    if (write) {
      if (!write.csrf.trim()) throw invalid();
      headers["X-CSRF-Token"] = write.csrf;
      init.method = write.upload ? "POST" : "DELETE";
      if (write.upload) {
        const { file, courseId, key } = write.upload;
        if (fileProblem([file]) || !/^[a-zA-Z0-9._:-]{1,128}$/.test(key)) throw invalid();
        headers["Idempotency-Key"] = key;
        const body = new FormData();
        body.append("file", file);
        if (courseId !== undefined) body.append("courseId", id(courseId));
        init.body = body;
      }
    }
    const operation = init.method + path.split("?")[0];
    const deadline = deadlines.get(operation);
    if (deadline && deadline > Date.now()) throw new WorkspaceError("http", 429, undefined, deadline);
    deadlines.delete(operation);
    // Let React dispose obsolete reads before dispatching them, including StrictMode remounts.
    await Promise.resolve();
    const response = await sendHttp(path, init, options);
    const mime = response.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
    if (response.ok && binary) return { data: undefined, response, mime };
    if (response.ok && mime !== "application/json") throw invalid();
    try {
      const data = await readWorkspaceResponse(response, "shared", signal, write?.upload ? [202] : write ? [200, 202] : [200]);
      return { data, response, mime };
    } catch (error) {
      if (signal.aborted || !(error instanceof WorkspaceError)) throw error;
      if (error.status === 429 && error.retryAt) deadlines.set(operation, error.retryAt);
      const labelDenied = write?.upload?.courseId && error.errorCode === "ACCESS_DENIED";
      // An unreadable error envelope must still close the scope on HTTP 401/403.
      if (response.status === 401 || (response.status === 403 && !labelDenied)) {
        onDenied?.(error.status ? error : new WorkspaceError("http", response.status));
      }
      throw error;
    }
  }
  const path = (documentId: string) => root + "/" + uuid(documentId);
  return {
    async list(filters: Filters, signal: AbortSignal) {
      const { q, status, page, courseId } = filters;
      if (q.length > 100 || !Number.isInteger(page) || page < 1 || page > 10000 ||
          !["", "pending", "processing", "completed", "failed"].includes(status)) throw invalid();
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (q) params.set("q", q);
      if (status) params.set("status", status);
      if (courseId !== undefined) params.set("courseId", id(courseId));
      return decodePage((await request(root + "?" + params, signal)).data, tenantId, filters);
    },
    async upload(upload: Upload, csrf: string, signal: AbortSignal) {
      const doc = decodeDocument((await request(root, signal, { csrf, upload })).data, tenantId);
      if (!originalAvailable(doc) || doc.courseId !== (upload.courseId ?? null) ||
          doc.byteSize !== upload.file.size || doc.contentType !== upload.file.type) throw invalid();
      return doc;
    },
    async detail(documentId: string, signal: AbortSignal) {
      return decodeDocument((await request(path(documentId), signal)).data, tenantId, documentId);
    },
    async processing(documentId: string, signal: AbortSignal) {
      return decodeProcessing((await request(path(documentId) + "/processing", signal)).data, tenantId, documentId);
    },
    async content(doc: PersonalDocument, signal: AbortSignal) {
      if (doc.tenantId !== tenantId || !originalAvailable(doc)) throw invalid();
      const { response, mime } = await request(path(doc.id) + "/content", signal, undefined, true);
      if (response.status !== 200 || mime !== doc.contentType) throw invalid();
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength < 5 || bytes.byteLength !== doc.byteSize) throw invalid();
      const signature = String.fromCharCode(...new Uint8Array(bytes, 0, 5));
      if (doc.format === "PDF" ? signature !== "%PDF-" : !signature.startsWith("PK\x03\x04")) throw invalid();
      return new Blob([bytes], { type: doc.contentType });
    },
    async remove(documentId: string, csrf: string, signal: AbortSignal) {
      const { data, response } = await request(path(documentId), signal, { csrf });
      return decodeDeletion(data, documentId, response.status);
    },
    async deletion(documentId: string, signal: AbortSignal) {
      return decodeDeletion((await request(path(documentId) + "/deletion", signal)).data, documentId);
    },
  };
}
export type PersonalApi = ReturnType<typeof createPersonalApi>;
