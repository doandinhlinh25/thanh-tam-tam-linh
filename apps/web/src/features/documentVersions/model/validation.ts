import { ApiError } from "../../../shared/api/apiError";
import { WorkspaceError } from "../../workspace/api/workspaceRequest";

/** Default contract ceiling (contracts/openapi/document-versions.v1.yaml). */
export const MAX_VERSION_PDF_BYTES = 10 * 1024 * 1024;
export const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{1,128}$/;

export function createVersionIdempotencyKey(prefix: "replace" | "restore"): string {
  const random = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `ver-${prefix}-${random}`.slice(0, 128);
}

export function fileFingerprint(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}:${file.type}`;
}

/** Synchronous metadata check before reading magic bytes. */
export function validatePdfMetadata(file: File | null | undefined): string | null {
  if (!file) return "Vui lòng chọn một tệp PDF để thay thế.";
  if (file.size <= 0) return "Tệp PDF rỗng. Vui lòng chọn tệp hợp lệ.";
  if (file.size > MAX_VERSION_PDF_BYTES) {
    return "Tệp PDF vượt quá giới hạn mặc định 10 MiB.";
  }
  const mime = file.type.trim().toLowerCase();
  const hasPdfExt = file.name.trim().toLowerCase().endsWith(".pdf");
  if (mime !== "application/pdf" || !hasPdfExt) {
    return "Chỉ chấp nhận tệp định dạng PDF (application/pdf, đuôi .pdf).";
  }
  return null;
}

async function readPrefixBytes(file: File, length: number): Promise<Uint8Array> {
  const slice = file.slice(0, length);
  if (typeof slice.arrayBuffer === "function") {
    const buffer = await slice.arrayBuffer();
    return new Uint8Array(buffer, 0, Math.min(length, buffer.byteLength));
  }
  return await new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(new Uint8Array(reader.result, 0, Math.min(length, reader.result.byteLength)));
      } else {
        reject(new Error("Unexpected FileReader result"));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error("FileReader failed"));
    reader.readAsArrayBuffer(slice);
  });
}

/** Async validation including 5-byte %PDF- magic header verification. */
export async function validateVersionPdf(file: File | null | undefined): Promise<string | null> {
  const metaError = validatePdfMetadata(file);
  if (metaError || !file) return metaError;
  if (file.size < 5) return "Tệp không có phần đầu PDF (%PDF-) hợp lệ.";
  try {
    const bytes = await readPrefixBytes(file, 5);
    const header = String.fromCharCode(...bytes);
    if (header !== "%PDF-") {
      return "Nội dung tệp không phải PDF hợp lệ (thiếu chữ ký %PDF-).";
    }
  } catch {
    return "Không thể đọc tệp PDF để kiểm tra định dạng. Vui lòng thử lại.";
  }
  return null;
}

export interface VersionErrorPresentation {
  message: string;
  retryAt?: number;
  revalidateSession: boolean;
  refreshVersions: boolean;
  rotateIdempotencyKey: boolean;
  featureDisabled: boolean;
  fieldErrors?: Record<string, string>;
}

export function describeVersionError(error: unknown): VersionErrorPresentation {
  const base: VersionErrorPresentation = {
    message: "Không thể hoàn thành thao tác phiên bản tài liệu. Vui lòng thử lại.",
    revalidateSession: false,
    refreshVersions: false,
    rotateIdempotencyKey: false,
    featureDisabled: false,
  };

  if (!(error instanceof ApiError)) {
    return base;
  }

  const retryAt = error instanceof WorkspaceError ? error.retryAt : undefined;

  if (error.kind === "aborted") {
    return { ...base, message: "Yêu cầu đã bị hủy." };
  }
  if (error.kind === "network") {
    return { ...base, message: "Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại." };
  }
  if (error.kind === "invalid-response") {
    return { ...base, message: "Phản hồi từ máy chủ không đúng định dạng phiên bản tài liệu." };
  }

  if (error.status === 401 || error.errorCode === "SESSION_INVALID") {
    return {
      ...base,
      message: "Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Đang xác minh lại phiên…",
      revalidateSession: true,
    };
  }

  if (error.status === 429) {
    return {
      ...base,
      message: "Quá nhiều yêu cầu trong thời gian ngắn. Vui lòng đợi hết thời gian chờ rồi thử lại.",
      retryAt,
    };
  }

  switch (error.errorCode) {
    case "FEATURE_DISABLED":
      return {
        ...base,
        message: "Tính năng quản lý phiên bản tài liệu chưa được bật trên máy chủ.",
        featureDisabled: true,
      };
    case "CSRF_INVALID":
      return {
        ...base,
        message: "Mã xác thực CSRF không hợp lệ hoặc đã hết hạn. Đang làm mới phiên…",
        revalidateSession: true,
      };
    case "ACCESS_DENIED":
      return {
        ...base,
        message: "Bạn không có quyền thực hiện thao tác này trên tài liệu của môn học.",
      };
    case "VALIDATION_FAILED":
      return {
        ...base,
        message: "Dữ liệu gửi lên chưa hợp lệ. Vui lòng kiểm tra lại tệp hoặc phiên bản hiện tại.",
        fieldErrors: error.fieldErrors,
      };
    case "RESOURCE_NOT_FOUND":
      return {
        ...base,
        message: "Không tìm thấy tài liệu, phiên bản hoặc tiến trình được yêu cầu.",
        refreshVersions: true,
      };
    case "DOCUMENT_SOURCE_MISSING":
      return {
        ...base,
        message: "Tệp nguồn của phiên bản này không còn tồn tại để khôi phục.",
        refreshVersions: true,
      };
    case "VERSION_CONFLICT":
      return {
        ...base,
        message: "Phiên bản hiện tại đã thay đổi bởi thao tác khác. Hãy tải lại danh sách phiên bản mới nhất trước khi tiếp tục.",
        refreshVersions: true,
      };
    case "VERSION_BUSY":
      return {
        ...base,
        message: "Tài liệu đang có phiên bản đang xử lý. Cần hoàn tất (COMPLETED/FAILED) trước khi tạo phiên bản mới.",
        refreshVersions: true,
      };
    case "IDEMPOTENCY_CONFLICT":
      return {
        ...base,
        message: "Khóa chống trùng lặp xung đột với một yêu cầu khác. Hệ thống đã tạo khóa mới để bạn gửi lại an toàn.",
        rotateIdempotencyKey: true,
      };
    case "VERSION_OPERATION_ABORTED":
      return {
        ...base,
        message: "Yêu cầu trước đó đã bị hủy trên máy chủ. Hệ thống đã cấp khóa mới để bạn thử lại.",
        rotateIdempotencyKey: true,
        refreshVersions: true,
      };
    case "VERSION_NOT_RESTORABLE":
      return {
        ...base,
        message: "Phiên bản này không thể khôi phục (có thể là bản hiện tại hoặc đang/đã bị xóa vĩnh viễn).",
        refreshVersions: true,
      };
    case "VERSION_SOURCE_UNVERIFIED":
    case "VERSION_SOURCE_CHANGED":
      return {
        ...base,
        message: "Tệp nguồn của phiên bản cũ không đạt kiểm tra toàn vẹn (checksum) nên không thể khôi phục.",
        refreshVersions: true,
      };
    case "VERSION_FILE_LIMIT":
      return {
        ...base,
        message: "Tệp PDF vượt quá giới hạn dung lượng cho phép của máy chủ.",
      };
    case "DOCUMENT_INVALID_FILE":
      return {
        ...base,
        message: "Máy chủ từ chối tệp vì không phải định dạng PDF hợp lệ.",
      };
    case "DEPENDENCY_UNAVAILABLE":
    case "DOCUMENT_STORAGE_UNAVAILABLE":
    case "VERSION_DATA_INVALID":
      return {
        ...base,
        message: "Dịch vụ lưu trữ hoặc xử lý phiên bản đang tạm gián đoạn. Phiên đăng nhập vẫn được giữ nguyên; vui lòng thử lại sau.",
      };
    default:
      if (error.status === 403) {
        return { ...base, message: "Bạn không có quyền truy cập hoặc thực hiện thao tác này." };
      }
      if (error.status === 413) {
        return { ...base, message: "Tệp PDF vượt quá giới hạn dung lượng cho phép." };
      }
      if (error.status === 415) {
        return { ...base, message: "Định dạng tệp không được hỗ trợ; chỉ chấp nhận PDF." };
      }
      if (error.status === 503) {
        return {
          ...base,
          message: "Dịch vụ phiên bản đang tạm thời không khả dụng. Vui lòng thử lại sau.",
        };
      }
      return base;
  }
}
