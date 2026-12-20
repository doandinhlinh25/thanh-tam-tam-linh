import type { CourseSummary } from "../../workspace/api/workspaceApi.types";
import type { Deletion, PersonalDocument } from "../api/personalDocument";
import { ApiError } from "../../../shared/api/apiError";

export interface Selection { id: string; fileName: string }
export interface Removal extends Selection { result?: Deletion; error?: unknown; checking?: boolean }
export interface Draft { file?: File; label?: CourseSummary; key?: string; message?: string; retryAt?: number }

/** Held only while this route is open. Reuse after revalidation requires the same account AND a fresh tenant list. */
export interface LibraryMemory {
  userId: string;
  tenantId: string;
  tenantPage: number;
  draft: Draft;
  removals: Removal[];
  accepted?: Selection;
}
export function newLibrary(userId: string, tenantId: string, tenantPage: number): LibraryMemory {
  return { userId, tenantId, tenantPage, draft: {}, removals: [] };
}

export function stateLabel(doc: PersonalDocument) {
  switch (doc.status) {
    case "UPLOADING": return "Đang lưu bản gốc";
    case "FAILED_UPLOAD": return "Chưa lưu được bản gốc";
    case "UPLOADED": return "Đã lưu bản gốc";
    case "QUEUED": return "Chờ xử lý";
    case "PROCESSING": return "Đang xử lý";
    case "COMPLETED": return "Đã xử lý";
    case "FAILED": return "Lỗi xử lý nội dung";
  }
}

export function problem(error: unknown) {
  if (error instanceof ApiError) {
    if (error.errorCode === "SOURCE_NOT_READY") return "Bản gốc chưa sẵn sàng. Hãy kiểm tra lại trạng thái.";
    if (error.errorCode === "UPLOAD_IN_PROGRESS") return "Máy chủ đang lưu tệp. Hãy đợi trước khi thử lại.";
    if (error.errorCode === "DOCUMENT_STORAGE_UNAVAILABLE") return "Kho tệp tạm thời không khả dụng. Hãy thử lại sau.";
    if (error.status === 400) return "Dữ liệu chưa hợp lệ. Hãy kiểm tra tệp và nhãn môn học.";
    if (error.status === 403) return "Bạn không có quyền dùng nhãn môn học này. Hãy đổi hoặc bỏ nhãn.";
    if (error.status === 404) return "Không tìm thấy tệp hoặc tệp không còn khả dụng.";
    if (error.status === 413) return "Tệp vượt giới hạn của dịch vụ. Hãy chọn tệp nhỏ hơn.";
    if (error.status === 415) return "Nội dung tệp không đúng định dạng PDF hoặc DOCX.";
    if (error.status === 429) return "Quá nhiều yêu cầu. Hãy đợi trước khi thử lại.";
    if (error.kind === "invalid-response") return "Dữ liệu trả về không hợp lệ. Hãy thử lại sau.";
    if (error.kind === "network") return "Không kết nối được dịch vụ. Hãy kiểm tra kết nối.";
  }
  return "Dịch vụ tạm thời không khả dụng. Hãy thử lại sau.";
}
