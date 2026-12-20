import { useEffect } from "react";
import { ApiError } from "../../../shared/api/apiError";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import { RetryAction } from "../../auth/components/RetryAction";
import { WorkspaceError } from "../../workspace/api/workspaceRequest";

interface ActivityErrorProps {
  error: unknown;
  context: "list" | "detail" | "export";
  onRetry?: () => void;
}

export function ActivityError({ error, context, onRetry }: ActivityErrorProps) {
  const { session } = useAuthSession();
  const e = error instanceof ApiError ? error : undefined;
  const expired = e?.kind === "api" && e.status === 401 && e.errorCode === "SESSION_INVALID";
  useEffect(() => {
    if (expired) session.revalidate();
  }, [expired, session]);

  let message =
    context === "export"
      ? "Không thể xuất tệp nhật ký hoạt động. Vui lòng thử lại."
      : context === "detail"
        ? "Không thể tải chi tiết sự kiện. Vui lòng thử lại."
        : "Không thể tải nhật ký hoạt động. Vui lòng thử lại.";

  if (expired) {
    message = "Phiên đăng nhập đã hết hạn. Đang kiểm tra lại phiên…";
  } else if (e?.errorCode === "FEATURE_DISABLED") {
    message = "Nhật ký hoạt động hiện chưa được bật trên máy chủ.";
  } else if (e?.status === 403) {
    message = "Chỉ Chủ sở hữu và Quản trị viên tổ chức mới có quyền xem hoặc xuất nhật ký hoạt động.";
  } else if (e?.status === 404) {
    message = "Không tìm thấy sự kiện này trong tổ chức hiện tại.";
  } else if (e?.status === 413 || e?.errorCode === "EXPORT_TOO_LARGE") {
    message = "Tệp xuất vượt quá giới hạn (tối đa 5.000 dòng hoặc 4 MiB). Hãy thu hẹp khoảng thời gian hoặc bộ lọc hành động rồi thử lại.";
  } else if (e?.status === 400) {
    message = "Bộ lọc không hợp lệ. Vui lòng kiểm tra khoảng thời gian (tối đa 366 ngày) và các mã ID 24 ký tự hex.";
  } else if (e?.status === 429) {
    message = "Quá nhiều yêu cầu. Vui lòng chờ trước khi thử lại.";
  } else if (e?.status === 502 || e?.status === 503 || e?.status === 504) {
    message = "Dịch vụ nhật ký tạm thời chưa khả dụng. Phiên đăng nhập của bạn vẫn được giữ nguyên.";
  } else if (e?.kind === "invalid-response") {
    message = "Dữ liệu nhật ký trả về không đúng định dạng hợp lệ. Vui lòng thử lại.";
  } else if (e?.kind === "network") {
    message = "Không kết nối được dịch vụ. Hãy kiểm tra mạng và thử lại.";
  }

  return (
    <div className="live-read-error activity-error">
      <p role="alert">{message}</p>
      {!expired && onRetry && (
        <RetryAction retryAt={error instanceof WorkspaceError ? error.retryAt : undefined} onRetry={async () => { onRetry(); }}>
          Thử lại
        </RetryAction>
      )}
    </div>
  );
}
