import { ApiError } from "../../../shared/api/apiError";
import { WorkspaceError } from "../../workspace/api/workspaceApi";

/** Matches backend MAX_UPLOAD_BYTES=10485760 (10 MiB) and DocumentContract.MAX_FILE_NAME_LENGTH=512. */
export const MAX_COURSE_PDF_BYTES = 10 * 1024 * 1024;
export const MAX_COURSE_PDF_NAME_LENGTH = 512;
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d] as const; // %PDF-

export type PdfValidationResult =
  | { ok: true; file: File }
  | { ok: false; message: string };

export function createIdempotencyKey(prefix: "upload" | "reprocess"): string {
  const random = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}:${random}`;
}

async function readHead(file: File, length: number): Promise<Uint8Array> {
  const slice = file.slice(0, length);
  if (typeof slice.arrayBuffer === "function") {
    return new Uint8Array(await slice.arrayBuffer());
  }
  return await new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsArrayBuffer(slice);
  });
}

export async function validateCoursePdf(file: File | null): Promise<PdfValidationResult> {
  if (!file) return { ok: false, message: "Vui lòng chọn tệp PDF cần tải lên." };
  const name = file.name.trim();
  if (!name) return { ok: false, message: "Tên tệp không được để trống." };
  if (file.name.length > MAX_COURSE_PDF_NAME_LENGTH) {
    return { ok: false, message: "Tên tệp vượt quá 512 ký tự cho phép." };
  }
  if (file.size <= 0) return { ok: false, message: "Tệp PDF rỗng. Vui lòng chọn tệp hợp lệ." };
  if (file.size > MAX_COURSE_PDF_BYTES) {
    return { ok: false, message: "Tệp vượt quá giới hạn 10 MB cho tài liệu khóa học." };
  }
  const hasPdfExt = name.toLowerCase().endsWith(".pdf");
  const hasPdfMime = file.type === "application/pdf";
  if (!hasPdfMime && !(file.type === "" && hasPdfExt)) {
    return { ok: false, message: "Chỉ chấp nhận tệp PDF (application/pdf)." };
  }
  if (!hasPdfExt && !hasPdfMime) {
    return { ok: false, message: "Chỉ chấp nhận tệp PDF có đuôi .pdf." };
  }
  let head: Uint8Array;
  try {
    head = await readHead(file, PDF_MAGIC.length);
  } catch {
    return { ok: false, message: "Không thể đọc tệp đã chọn. Vui lòng chọn lại." };
  }
  if (head.length < PDF_MAGIC.length || PDF_MAGIC.some((byte, idx) => head[idx] !== byte)) {
    return { ok: false, message: "Tệp không có chữ ký PDF (%PDF-) hợp lệ." };
  }
  // Normalize empty browser MIME on verified .pdf + %PDF- files so Spring UploadRequest accepts application/pdf.
  const normalized = file.type === "application/pdf"
    ? file
    : new File([file], file.name, { type: "application/pdf", lastModified: file.lastModified });
  return { ok: true, file: normalized };
}

export interface WriteErrorPresentation {
  message: string;
  expired: boolean;
  retryAt?: number;
  rotateKey: boolean;
  refreshState: boolean;
}

export function describeCourseWriteError(error: unknown, action: "upload" | "reprocess"): WriteErrorPresentation {
  const apiError = error instanceof ApiError ? error : undefined;
  const retryAt = error instanceof WorkspaceError ? error.retryAt : undefined;
  const code = apiError?.errorCode;
  const status = apiError?.status;

  if (apiError?.kind === "api" && status === 401 && code === "SESSION_INVALID") {
    return { message: "Phiên đăng nhập đã hết hạn. Đang kiểm tra lại phiên…", expired: true, rotateKey: false, refreshState: false };
  }
  if (code === "ORIGIN_NOT_ALLOWED") {
    return { message: "Nguồn truy cập (Origin) không được phép thực hiện tải lên. Vui lòng kiểm tra cấu hình cổng gateway.", expired: false, rotateKey: false, refreshState: false };
  }
  if (code === "CSRF_REQUIRED") {
    return { message: "Thiếu mã xác thực CSRF. Hãy làm mới trang hoặc kiểm tra lại phiên đăng nhập.", expired: false, rotateKey: false, refreshState: false };
  }
  if (code === "FEATURE_DISABLED") {
    return {
      message: action === "reprocess"
        ? "Tính năng xử lý lại tài liệu chưa được bật trên máy chủ."
        : "Tính năng tài liệu chưa được bật trên máy chủ.",
      expired: false, rotateKey: false, refreshState: action === "reprocess",
    };
  }
  if (status === 403 || code === "ACCESS_DENIED") {
    return {
      message: action === "upload"
        ? "Bạn không có quyền tải tài liệu lên môn học này."
        : "Bạn không có quyền xử lý lại tài liệu này.",
      expired: false, rotateKey: false, refreshState: false,
    };
  }
  if (status === 413 || code === "DOCUMENT_FILE_TOO_LARGE") {
    return { message: "Tệp vượt quá dung lượng tối đa máy chủ cho phép (10 MB).", expired: false, rotateKey: true, refreshState: false };
  }
  if (status === 415 || code === "DOCUMENT_FILE_INVALID") {
    return { message: "Máy chủ từ chối tệp: chỉ chấp nhận PDF hợp lệ có chữ ký %PDF-.", expired: false, rotateKey: true, refreshState: false };
  }
  if (code === "DOCUMENT_UPLOAD_INVALID" || code === "VALIDATION_FAILED" || status === 400) {
    return {
      message: action === "upload"
        ? "Yêu cầu tải lên chưa hợp lệ. Hãy kiểm tra môn học và tệp PDF đã chọn."
        : "Yêu cầu xử lý lại không hợp lệ. Vui lòng thử lại.",
      expired: false, rotateKey: true, refreshState: false,
    };
  }
  if (code === "DOCUMENT_IDEMPOTENCY_CONFLICT" || code === "IDEMPOTENCY_CONFLICT") {
    return { message: "Khóa chống trùng đã được sử dụng cho nội dung/phiên bản khác. Hãy thử gửi lại.", expired: false, rotateKey: true, refreshState: action === "reprocess" };
  }
  if (code === "DOCUMENT_SOURCE_MISSING") {
    return { message: "Tệp PDF gốc không còn tồn tại để xử lý lại. Vui lòng tải lên tệp mới.", expired: false, rotateKey: true, refreshState: true };
  }
  if (code === "REPROCESS_NOT_ALLOWED" || code === "PROCESSING_CONFLICT") {
    return { message: "Trạng thái tài liệu hiện không cho phép xử lý lại. Hệ thống đã cập nhật trạng thái mới nhất.", expired: false, rotateKey: true, refreshState: true };
  }
  if (status === 404 || code === "RESOURCE_NOT_FOUND") {
    return { message: "Không tìm thấy tài liệu hoặc môn học trong phạm vi được phép.", expired: false, rotateKey: true, refreshState: true };
  }
  if (status === 429 || code === "RETRY_RATE_LIMITED") {
    return {
      message: action === "reprocess"
        ? "Tài liệu đã vượt giới hạn số lần xử lý lại trong giờ. Vui lòng chờ trước khi thử lại."
        : "Quá nhiều yêu cầu tải lên. Vui lòng chờ trước khi thử lại.",
      expired: false, retryAt, rotateKey: false, refreshState: false,
    };
  }
  if (status === 503 || status === 504 || code === "DOCUMENT_QUEUE_UNAVAILABLE" || code === "DOCUMENT_DEPENDENCY_UNAVAILABLE" || code === "DEPENDENCY_UNAVAILABLE" || code === "DEPENDENCY_TIMEOUT") {
    return { message: "Dịch vụ tạm thời chưa khả dụng. Phiên đăng nhập của bạn được giữ lại; bạn có thể thử lại.", expired: false, retryAt, rotateKey: false, refreshState: false };
  }
  if (apiError?.kind === "invalid-response") {
    return { message: "Phản hồi từ máy chủ không hợp lệ. Vui lòng làm mới trạng thái để kiểm tra.", expired: false, rotateKey: false, refreshState: true };
  }
  if (apiError?.kind === "network") {
    return { message: "Không thể kết nối tới dịch vụ. Kết quả chưa xác định; bạn có thể thử gửi lại an toàn.", expired: false, rotateKey: false, refreshState: false };
  }
  return {
    message: action === "upload" ? "Không thể tải tài liệu lên. Vui lòng thử lại." : "Không thể gửi yêu cầu xử lý lại. Vui lòng thử lại.",
    expired: false, retryAt, rotateKey: false, refreshState: false,
  };
}
