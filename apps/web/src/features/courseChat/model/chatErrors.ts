import { ApiError } from "../../../shared/api/apiError";
import { WorkspaceError } from "../../workspace/api/workspaceRequest";

export interface ChatErrorView {
  message: string;
  /** The same question may be sent again with the same Idempotency-Key. */
  retryable: boolean;
  retryAt?: number;
  sessionExpired?: boolean;
}

export function describeDeleteError(error: unknown): string {
  const status = error instanceof ApiError ? error.status : undefined;
  if (status === 401) return "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.";
  if (status === 403) return "Không xóa được: phiên cần làm mới hoặc bạn không có quyền.";
  if (status === 429) return "Bạn thao tác quá nhanh. Hãy chờ một lát rồi thử lại.";
  return "Không xóa được cuộc trò chuyện. Hãy thử lại.";
}

/** Turns a failed ask into a user-facing state. Never reads the server's free-form message. */
export function describeChatError(error: unknown): ChatErrorView {
  if (!(error instanceof ApiError)) return { message: "Đã có lỗi không xác định. Câu hỏi của bạn vẫn được giữ lại.", retryable: true };
  const retryAt = error instanceof WorkspaceError ? error.retryAt : undefined;
  if (error.kind === "network") return { message: "Không kết nối được máy chủ. Kiểm tra mạng rồi gửi lại.", retryable: true };
  if (error.kind === "invalid-response") return { message: "Máy chủ trả về dữ liệu không hợp lệ. Hãy thử gửi lại.", retryable: true };
  switch (error.status) {
    case 400: return { message: "Câu hỏi chưa hợp lệ. Hãy viết câu hỏi từ 1 đến 4000 ký tự.", retryable: false };
    case 401: return { message: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.", retryable: false, sessionExpired: true };
    case 403: return error.errorCode?.startsWith("CSRF")
      ? { message: "Phiên làm việc cần được làm mới. Hãy tải lại trang rồi gửi lại.", retryable: false }
      : { message: "Bạn không có quyền hỏi đáp trong môn học này.", retryable: false };
    case 404: return { message: "Không tìm thấy môn học hoặc cuộc trò chuyện này.", retryable: false };
    case 409: return { message: "Câu hỏi này đang được xử lý hoặc đã gửi với nội dung khác. Hãy mở lại lịch sử để xem kết quả.", retryable: false };
    case 429: return { message: "Bạn đã hết lượt hỏi tạm thời. Hãy chờ rồi gửi lại.", retryable: true, retryAt };
    case 502:
    case 503: return { message: "Trợ lý AI đang bận hoặc tạm thời không sẵn sàng. Hãy thử lại sau ít phút.", retryable: true, retryAt };
    case 504: return { message: "Trợ lý AI phản hồi quá lâu. Câu trả lời có thể vẫn được lưu; hãy xem lại lịch sử hoặc gửi lại.", retryable: true, retryAt };
    default: return { message: "Không gửi được câu hỏi. Hãy thử lại.", retryable: true, retryAt };
  }
}
