import { ApiError } from "../../../shared/api/apiError";
import { isAborted, sendHttp, type HttpOptions } from "../../../shared/api/httpTransport";

export class WorkspaceError extends ApiError {
  constructor(kind: ApiError["kind"], status?: number, code?: string, readonly retryAt?: number, fields?: Record<string, string>) {
    super("Yêu cầu không thành công.", kind, status, code, fields);
  }
}

export const invalid = () => new WorkspaceError("invalid-response");
export const object = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw invalid();
  return v as Record<string, unknown>;
};
export const text = (v: unknown): string => { if (typeof v !== "string") throw invalid(); return v; };
export const bool = (v: unknown): boolean => { if (typeof v !== "boolean") throw invalid(); return v; };
export const count = (v: unknown, min = 0): number => {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < min) throw invalid(); return v;
};
export const nullableCount = (v: unknown) => v === null ? null : count(v);
export const instant = (v: unknown): string => { const s = text(v); if (!Number.isFinite(Date.parse(s))) throw invalid(); return s; };
export const nullableInstant = (v: unknown) => v === null ? null : instant(v);
export const id = (v: unknown): string => { const s = text(v); if (!/^[a-f0-9]{24}$/.test(s)) throw invalid(); return s; };
export const segment = (v: string): string => {
  if (!v || v === "." || v === ".." || /[\s/\\?#\u0000-\u001f]/.test(v)) throw invalid();
  return encodeURIComponent(v);
};
export const array = <T>(v: unknown, decode: (item: unknown) => T): T[] => { if (!Array.isArray(v)) throw invalid(); return v.map(decode); };
export const match = (actual: string, expected?: string) => { if (expected !== undefined && actual !== expected) throw invalid(); };
export const unique = <T extends { id: string }>(items: T[]) => { if (new Set(items.map(item => item.id)).size !== items.length) throw invalid(); return items; };

function decodeError(v: Record<string, unknown>, envelope: "shared" | "reporting", status: number, retryAt?: number) {
  if (envelope === "shared" && v.successful === false && v.data === null) {
    const e = object(v.error);
    text(e.errorMessage);
    const fields = Object.entries(object(e.fieldErrors)).map(([name, value]) => [name, text(value)]);
    return new WorkspaceError("api", status, text(e.errorCode), retryAt, Object.fromEntries(fields));
  }
  if (envelope === "reporting" && v.code === "error") {
    text(v.message);
    return new WorkspaceError("api", status, v.reasonCode === undefined ? undefined : text(v.reasonCode), retryAt);
  }
}

export async function workspaceRequest(options: HttpOptions, path: string, envelope: "shared" | "reporting", signal?: AbortSignal, tenantId?: string, post?: { csrf: string; body: unknown }) {
  const headers: Record<string, string> = {};
  if (tenantId) headers["X-Tenant-Id"] = id(tenantId);
  if (post) {
    if (!post.csrf.trim() || !tenantId) throw invalid();
    headers["Content-Type"] = "application/json";
    headers["X-CSRF-Token"] = post.csrf;
  }
  const response = await sendHttp(path, {
    signal, cache: "no-store", headers,
    ...(post ? { method: "POST", body: JSON.stringify(post.body) } : {}),
  }, options);
  return readWorkspaceResponse(response, envelope, signal);
}

export async function readWorkspaceResponse(response: Response, envelope: "shared" | "reporting", signal?: AbortSignal, expected: readonly number[] = [200]) {
  const retry = response.headers.get("Retry-After");
  const retryTime = retry && /^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : retry ? Date.parse(retry) : NaN;
  const retryAt = Number.isFinite(retryTime) && retryTime > Date.now() ? retryTime : undefined;
  let body: unknown;
  try { body = await response.json(); }
  catch (error) {
    if (isAborted(error, signal)) throw new WorkspaceError("aborted", response.status);
    throw new WorkspaceError(response.ok ? "invalid-response" : "http", response.status, undefined, retryAt);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new WorkspaceError(response.ok ? "invalid-response" : "http", response.status, undefined, retryAt);
  const v = object(body);
  let apiError: WorkspaceError | undefined;
  try { apiError = decodeError(v, envelope, response.status, retryAt); }
  catch (error) {
    // A malformed error body cannot cancel a rate limit from the HTTP headers.
    if (response.status === 429 && error instanceof WorkspaceError) throw new WorkspaceError("http", 429, undefined, retryAt);
    throw error;
  }
  if (apiError) throw apiError;
  if (!response.ok) throw new WorkspaceError("http", response.status, undefined, retryAt);
  if (!expected.includes(response.status) || (envelope === "shared" ? v.successful !== true || v.error !== null : v.code !== "success")) throw invalid();
  return v.data;
}
