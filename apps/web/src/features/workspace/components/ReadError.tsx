import { useEffect } from "react";
import { ApiError } from "../../../shared/api/apiError";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import { RetryAction } from "../../auth/components/RetryAction";
import { WorkspaceError } from "../api/workspaceApi";

export function ReadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { session } = useAuthSession();
  const e = error instanceof ApiError ? error : undefined;
  const expired = e?.kind === "api" && e.status === 401 && e.errorCode === "SESSION_INVALID";
  useEffect(() => { if (expired) session.revalidate(); }, [expired, session]);
  let message = "Không thể tải dữ liệu. Vui lòng thử lại.";
  if (expired) message = "Phiên đăng nhập đã hết hạn. Đang kiểm tra lại phiên…";
  else if (e?.errorCode === "FEATURE_DISABLED") message = "Chức năng này chưa được bật cho tổ chức.";
  else if (e?.status === 403) message = "Bạn không có quyền xem dữ liệu này. Hãy chọn tổ chức hoặc môn học khác.";
  else if (e?.status === 404) message = "Không tìm thấy dữ liệu hoặc đường dẫn dịch vụ chưa sẵn sàng. Hãy chọn lại phạm vi hoặc thử lại.";
  else if (e?.status === 429) message = "Quá nhiều yêu cầu. Vui lòng chờ trước khi thử lại.";
  else if (e?.status === 503 || e?.status === 504) message = "Dịch vụ tạm thời chưa khả dụng. Phiên đăng nhập của bạn được giữ lại.";
  else if (e?.kind === "invalid-response") message = "Dữ liệu trả về chưa hợp lệ. Vui lòng thử lại hoặc liên hệ hỗ trợ.";
  else if (e?.kind === "network") message = "Không kết nối được dịch vụ. Hãy kiểm tra kết nối và thử lại.";
  return <div className="live-read-error"><p role="alert">{message}</p>{!expired && <RetryAction retryAt={error instanceof WorkspaceError ? error.retryAt : undefined} onRetry={async () => { onRetry(); }}>Thử lại</RetryAction>}</div>;
}
