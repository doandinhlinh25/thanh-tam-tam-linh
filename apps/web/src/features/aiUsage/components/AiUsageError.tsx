import { useEffect } from "react";
import { ApiError } from "../../../shared/api/apiError";
import { Button } from "../../../shared/ui/Primitives";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import { RetryAction } from "../../auth/components/RetryAction";
import { WorkspaceError } from "../../workspace/api/workspaceRequest";

interface AiUsageErrorProps {
  error: unknown;
  hasCourseFilter: boolean;
  onRetry: () => void;
  onClearCourse?: () => void;
}

export function AiUsageError({ error, hasCourseFilter, onRetry, onClearCourse }: AiUsageErrorProps) {
  const { session } = useAuthSession();
  const e = error instanceof ApiError ? error : undefined;
  const expired = e?.kind === "api" && e.status === 401 && e.errorCode === "SESSION_INVALID";
  useEffect(() => {
    if (expired) session.revalidate();
  }, [expired, session]);

  let message = "Không thể tải báo cáo tiêu thụ AI. Vui lòng thử lại.";
  let retryLabel = "Thử lại";
  if (expired) {
    message = "Phiên đăng nhập đã hết hạn. Đang kiểm tra lại phiên…";
  } else if (e?.status === 409 && e.errorCode === "SCOPE_CHANGED") {
    message = "Phạm vi quyền báo cáo hoặc ngày UTC vừa thay đổi trong lúc tải. Vui lòng tải lại báo cáo mới.";
    retryLabel = "Tải lại báo cáo";
  } else if (e?.errorCode === "FEATURE_DISABLED") {
    message = "Báo cáo tiêu thụ AI hiện chưa được bật trên máy chủ.";
  } else if (e?.status === 403) {
    message = "Bạn không có quyền xem báo cáo tiêu thụ AI của tổ chức này.";
  } else if (e?.status === 404) {
    message = hasCourseFilter
      ? "Môn học đang lọc không còn khả dụng hoặc bạn không còn quyền truy cập. Hãy bỏ lọc môn học hoặc thử lại."
      : "Không tìm thấy tài nguyên báo cáo tiêu thụ AI. Vui lòng thử lại.";
  } else if (e?.status === 400) {
    message = "Tham số lọc không hợp lệ (kiểm tra khoảng ngày UTC tối đa 93 ngày và tên model chính xác).";
  } else if (e?.status === 429) {
    message = "Quá nhiều yêu cầu. Vui lòng chờ trước khi thử lại.";
  } else if (e?.status === 502 || e?.status === 503 || e?.status === 504) {
    message = "Dịch vụ báo cáo tạm thời chưa khả dụng. Phiên đăng nhập của bạn vẫn được giữ nguyên.";
  } else if (e?.kind === "invalid-response") {
    message = "Dữ liệu báo cáo trả về không đúng định dạng hợp lệ. Vui lòng thử lại hoặc liên hệ hỗ trợ.";
  } else if (e?.kind === "network") {
    message = "Không kết nối được dịch vụ. Hãy kiểm tra mạng và thử lại.";
  }

  return (
    <div className="live-read-error ai-usage-error">
      <p role="alert">{message}</p>
      {!expired && (
        <div className="ai-usage-error-actions">
          <RetryAction retryAt={error instanceof WorkspaceError ? error.retryAt : undefined} onRetry={async () => { onRetry(); }}>
            {retryLabel}
          </RetryAction>
          {e?.status === 404 && hasCourseFilter && onClearCourse && (
            <Button variant="ghost" onClick={onClearCourse}>Bỏ lọc môn học</Button>
          )}
        </div>
      )}
    </div>
  );
}
