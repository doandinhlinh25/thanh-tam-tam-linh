import { ApiError } from "../../../shared/api/apiError";

export const STORAGE_QUOTA_ERROR_CODES = [
  "STORAGE_QUOTA_EXCEEDED",
  "STORAGE_RESERVATION_CONFLICT",
  "STORAGE_ACCOUNT_NOT_READY",
  "STORAGE_POLICY_UNAVAILABLE",
  "STORAGE_ACCOUNT_UNAVAILABLE",
] as const;

export type StorageQuotaErrorCode = (typeof STORAGE_QUOTA_ERROR_CODES)[number];

export interface StorageUploadErrorPresentation {
  code: StorageQuotaErrorCode;
  message: string;
  rotateKey: boolean;
  retryable: boolean;
  preserveSession: true;
  retryAt?: number;
}

export interface StorageReadErrorPresentation {
  kind: "expired" | "feature-disabled" | "access-denied" | "unavailable" | "error";
  message: string;
  retryable: boolean;
  retryAt?: number;
}

export function isStorageQuotaErrorCode(code: string | undefined): code is StorageQuotaErrorCode {
  return !!code && (STORAGE_QUOTA_ERROR_CODES as readonly string[]).includes(code);
}

function extractRetryAt(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const value = (error as { retryAt?: unknown }).retryAt;
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/**
 * Shared mapper for course & personal document upload quota errors from PR #44 (UploadQuotaFailure).
 * Returns null for non-storage errors so existing upload error mappers fall through unchanged.
 */
export function describeStorageUploadError(error: unknown): StorageUploadErrorPresentation | null {
  const apiError = error instanceof ApiError ? error : undefined;
  const code = apiError?.errorCode;
  if (!isStorageQuotaErrorCode(code)) return null;
  const retryAt = extractRetryAt(error);

  switch (code) {
    case "STORAGE_QUOTA_EXCEEDED":
      return {
        code,
        message:
          "Tổ chức đã đạt hạn mức dung lượng lưu trữ. Không thể tải tệp này lên — hãy xóa bớt tài liệu không cần thiết hoặc liên hệ quản trị viên tổ chức.",
        rotateKey: true,
        retryable: false,
        preserveSession: true,
      };
    case "STORAGE_RESERVATION_CONFLICT":
      return {
        code,
        message:
          "Yêu cầu tải lên bị xung đột dung lượng với lượt gửi trước. Vui lòng chọn lại tệp và thử lại.",
        rotateKey: true,
        retryable: true,
        preserveSession: true,
      };
    case "STORAGE_ACCOUNT_NOT_READY":
      return {
        code,
        message:
          "Sổ dung lượng lưu trữ của tổ chức chưa sẵn sàng. Phiên đăng nhập được giữ lại; bạn có thể thử gửi lại sau bằng cùng lượt tải.",
        rotateKey: false,
        retryable: true,
        preserveSession: true,
        retryAt,
      };
    case "STORAGE_POLICY_UNAVAILABLE":
      return {
        code,
        message:
          "Chưa xác minh được hạn mức dung lượng lưu trữ. Phiên đăng nhập được giữ lại; bạn có thể thử gửi lại an toàn.",
        rotateKey: false,
        retryable: true,
        preserveSession: true,
        retryAt,
      };
    case "STORAGE_ACCOUNT_UNAVAILABLE":
      return {
        code,
        message:
          "Chưa cập nhật được sổ dung lượng lưu trữ. Phiên đăng nhập được giữ lại; bạn có thể thử gửi lại an toàn.",
        rotateKey: false,
        retryable: true,
        preserveSession: true,
        retryAt,
      };
  }
}

/** Maps GET /api/v1/tenants/{tenantId}/storage error states without logging out on 503. */
export function describeStorageReadError(error: unknown): StorageReadErrorPresentation {
  const apiError = error instanceof ApiError ? error : undefined;
  const retryAt = extractRetryAt(error);
  const code = apiError?.errorCode;
  const status = apiError?.status;

  if (apiError?.kind === "api" && status === 401 && code === "SESSION_INVALID") {
    return {
      kind: "expired",
      message: "Phiên đăng nhập đã hết hạn. Đang kiểm tra lại phiên…",
      retryable: false,
    };
  }
  if (code === "FEATURE_DISABLED") {
    return {
      kind: "feature-disabled",
      message: "Tính năng theo dõi hạn mức lưu trữ chưa được bật cho tổ chức này.",
      retryable: false,
    };
  }
  if (status === 403 || code === "ACCESS_DENIED") {
    return {
      kind: "access-denied",
      message: "Bạn không có quyền xem thông tin dung lượng lưu trữ của tổ chức này.",
      retryable: false,
    };
  }
  if (code === "STORAGE_ACCOUNT_NOT_READY") {
    return {
      kind: "unavailable",
      message: "Sổ dung lượng lưu trữ của tổ chức chưa được khởi tạo. Phiên đăng nhập được giữ lại.",
      retryable: true,
      retryAt,
    };
  }
  if (code === "STORAGE_POLICY_UNAVAILABLE" || code === "STORAGE_ACCOUNT_UNAVAILABLE" || status === 503 || status === 504) {
    return {
      kind: "unavailable",
      message: "Dịch vụ dung lượng lưu trữ tạm thời chưa khả dụng. Phiên đăng nhập của bạn được giữ lại.",
      retryable: true,
      retryAt,
    };
  }
  if (status === 429) {
    return {
      kind: "error",
      message: "Quá nhiều yêu cầu kiểm tra dung lượng. Vui lòng chờ trước khi thử lại.",
      retryable: true,
      retryAt,
    };
  }
  if (apiError?.kind === "invalid-response") {
    return {
      kind: "error",
      message: "Dữ liệu dung lượng lưu trữ trả về chưa hợp lệ. Vui lòng thử lại hoặc liên hệ hỗ trợ.",
      retryable: true,
    };
  }
  if (apiError?.kind === "network") {
    return {
      kind: "error",
      message: "Không kết nối được dịch vụ dung lượng lưu trữ. Hãy kiểm tra kết nối và thử lại.",
      retryable: true,
    };
  }
  return {
    kind: "error",
    message: "Không thể tải thông tin dung lượng lưu trữ. Vui lòng thử lại.",
    retryable: true,
    retryAt,
  };
}
