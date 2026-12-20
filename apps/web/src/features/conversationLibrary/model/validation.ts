import { ApiError } from "../../../shared/api/apiError";
import { WorkspaceError } from "../../workspace/api/workspaceRequest";
import type { ConversationPatchInput, ExportFormat } from "../api/conversationLibraryApi.types";

export const MAX_SEARCH_QUERY_LENGTH = 100;
export const MAX_CURSOR_LENGTH = 2048;
export const MAX_TITLE_LENGTH = 120;
export const MAX_REVISION = 9007199254740990;

const TENANT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;
const CONVERSATION_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export function normalizeTenantId(value: string): string {
  const trimmed = value.trim();
  if (!TENANT_ID_PATTERN.test(trimmed)) {
    throw new WorkspaceError("invalid-response");
  }
  return trimmed.toLowerCase();
}

export function validateConversationId(value: string): string {
  const trimmed = value.trim();
  if (!CONVERSATION_ID_PATTERN.test(trimmed)) {
    throw new WorkspaceError("invalid-response");
  }
  return trimmed;
}

export function validateSearchQuery(value: string): { ok: true; value: string } | { ok: false; message: string } {
  const trimmed = value.trim();
  if (trimmed.length > MAX_SEARCH_QUERY_LENGTH) {
    return {
      ok: false,
      message: `Từ khóa tìm kiếm tối đa ${MAX_SEARCH_QUERY_LENGTH} ký tự.`,
    };
  }
  return { ok: true, value: trimmed };
}

export function hasAsciiControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) {
      return true;
    }
  }
  return false;
}

export function validateConversationTitle(
  rawTitle: string,
  currentTitle?: string | null,
): { ok: true; value: string } | { ok: false; message: string } {
  const trimmed = rawTitle.trim();
  if (trimmed.length === 0) {
    return { ok: false, message: "Tiêu đề hội thoại không được để trống." };
  }
  if (trimmed.length > MAX_TITLE_LENGTH) {
    return {
      ok: false,
      message: `Tiêu đề hội thoại tối đa ${MAX_TITLE_LENGTH} ký tự.`,
    };
  }
  if (hasAsciiControlChars(trimmed)) {
    return {
      ok: false,
      message: "Tiêu đề không được chứa ký tự điều khiển.",
    };
  }
  if (currentTitle !== undefined && currentTitle !== null && trimmed === currentTitle.trim()) {
    return {
      ok: false,
      message: "Tiêu đề mới trùng với tiêu đề hiện tại.",
    };
  }
  return { ok: true, value: trimmed };
}

export function validateRevision(value: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > MAX_REVISION) {
    throw new WorkspaceError("invalid-response");
  }
  return value;
}

export function buildPatchPayload(input: ConversationPatchInput): Record<string, unknown> {
  const revision = validateRevision(input.revision);
  const payload: Record<string, unknown> = { revision };
  let changeCount = 0;

  if (input.title !== undefined) {
    const checked = validateConversationTitle(input.title);
    if (!checked.ok) {
      throw new WorkspaceError("api", 400, "VALIDATION_FAILED");
    }
    payload.title = checked.value;
    changeCount += 1;
  }
  if (input.pinned !== undefined) {
    if (typeof input.pinned !== "boolean") {
      throw new WorkspaceError("invalid-response");
    }
    payload.pinned = input.pinned;
    changeCount += 1;
  }
  if (input.archived !== undefined) {
    if (typeof input.archived !== "boolean") {
      throw new WorkspaceError("invalid-response");
    }
    payload.archived = input.archived;
    changeCount += 1;
  }

  if (changeCount === 0) {
    throw new WorkspaceError("api", 400, "VALIDATION_FAILED");
  }
  return payload;
}

export function sanitizeExportFilename(
  contentDisposition: string | null,
  conversationId: string,
  format: ExportFormat,
): string {
  const fallback = `conversation-${conversationId}.${format}`;
  if (!contentDisposition) {
    return fallback;
  }
  const match = /filename\*?=(?:UTF-8'')?["']?([^"';\r\n]+)["']?/i.exec(contentDisposition);
  if (!match?.[1]) {
    return fallback;
  }
  const base = match[1].split(/[\\/]/).pop()?.trim() ?? "";
  const cleaned = base.replace(/[^A-Za-z0-9._-]/g, "_");
  if (
    !cleaned ||
    cleaned === "." ||
    cleaned === ".." ||
    cleaned.length > 180 ||
    !cleaned.toLowerCase().endsWith(`.${format}`)
  ) {
    return fallback;
  }
  return cleaned;
}

export type ClassifiedConversationError = {
  kind:
    | "aborted"
    | "session-invalid"
    | "feature-disabled"
    | "csrf-invalid"
    | "access-denied"
    | "not-found"
    | "conflict"
    | "export-too-large"
    | "rate-limited"
    | "validation"
    | "dependency"
    | "network"
    | "unknown";
  message: string;
  retryAt?: number;
  shouldRevalidate?: boolean;
  shouldRefresh?: boolean;
};

export function classifyConversationError(error: unknown): ClassifiedConversationError {
  if (error instanceof ApiError) {
    const retryAt = error instanceof WorkspaceError ? error.retryAt : undefined;
    if (error.kind === "aborted") {
      return { kind: "aborted", message: "Yêu cầu đã bị hủy." };
    }
    if (error.kind === "network") {
      return {
        kind: "network",
        message: "Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại.",
      };
    }
    if (error.status === 401 || error.errorCode === "SESSION_INVALID") {
      return {
        kind: "session-invalid",
        message: "Phiên đăng nhập đã hết hạn. Đang xác minh lại phiên…",
        shouldRevalidate: true,
      };
    }
    if (error.status === 403 && error.errorCode === "FEATURE_DISABLED") {
      return {
        kind: "feature-disabled",
        message: "Tính năng thư viện hội thoại hiện chưa được bật trên máy chủ.",
      };
    }
    if (error.status === 403 && (error.errorCode === "CSRF_INVALID" || error.errorCode === "ORIGIN_INVALID")) {
      return {
        kind: "csrf-invalid",
        message: "Mã bảo vệ phiên (CSRF) hoặc nguồn yêu cầu không hợp lệ. Hãy thử lại.",
      };
    }
    if (error.status === 403) {
      return {
        kind: "access-denied",
        message: "Bạn không có quyền truy cập tổ chức hoặc môn học của hội thoại này.",
      };
    }
    if (error.status === 404 || error.errorCode === "RESOURCE_NOT_FOUND") {
      return {
        kind: "not-found",
        message: "Không tìm thấy hội thoại hoặc hội thoại đã bị xóa.",
        shouldRefresh: true,
      };
    }
    if (error.status === 409 || error.errorCode === "CONFLICT") {
      return {
        kind: "conflict",
        message: "Hội thoại vừa được cập nhật ở nơi khác. Hệ thống đã tải lại phiên bản mới nhất, hãy kiểm tra và thử lại.",
        shouldRefresh: true,
      };
    }
    if (error.status === 413 || error.errorCode === "EXPORT_TOO_LARGE") {
      return {
        kind: "export-too-large",
        message: "Hội thoại vượt quá giới hạn xuất tối đa (2.000 tin nhắn hoặc 4 MiB) nên không thể xuất.",
      };
    }
    if (error.status === 429) {
      return {
        kind: "rate-limited",
        message: "Bạn thao tác quá nhanh. Vui lòng chờ hết thời gian đếm ngược rồi thử lại.",
        retryAt,
      };
    }
    if (error.status === 400 || error.errorCode === "VALIDATION_FAILED") {
      return {
        kind: "validation",
        message: "Dữ liệu gửi lên chưa hợp lệ. Hãy kiểm tra lại nội dung và thử lại.",
      };
    }
    if (
      error.status === 502 ||
      error.status === 503 ||
      error.status === 504 ||
      error.errorCode === "DEPENDENCY_UNAVAILABLE" ||
      error.errorCode === "DEPENDENCY_TIMEOUT" ||
      error.errorCode === "AUTH_DEPENDENCY_FAILURE" ||
      error.errorCode === "AUTH_DEPENDENCY_TIMEOUT" ||
      error.errorCode === "AUTH_DEPENDENCY_INVALID_RESPONSE"
    ) {
      return {
        kind: "dependency",
        message: "Dịch vụ hội thoại tạm thời quá tải hoặc chưa sẵn sàng. Vui lòng thử lại sau.",
      };
    }
    if (error.kind === "invalid-response") {
      return {
        kind: "unknown",
        message: "Phản hồi từ máy chủ không đúng định dạng mong đợi.",
      };
    }
  }
  return {
    kind: "unknown",
    message: "Đã xảy ra lỗi không xác định. Vui lòng thử lại.",
  };
}
