import { useEffect, useRef, useState } from "react";
import { ApiError } from "../../../shared/api/apiError";
import { Button } from "../../../shared/ui/Primitives";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import type { DocumentReference, Scope } from "../../workspace/api/workspaceApi.types";
import { courseDeletionApi as defaultApi, type CourseDeletionApi } from "../api/courseDeletionApi";

interface Props {
  scope: Scope;
  reference: DocumentReference;
  fileName: string;
  /** Called once Document accepted the deletion, so lists can refresh and the panel can close. */
  onDeleted: () => void;
  api?: CourseDeletionApi;
}

/** Document's own "no such document or deletion"; a missing route or a proxy 404 must not read as success. */
const gone = (error: unknown) => error instanceof ApiError && error.status === 404 && error.errorCode === "RESOURCE_NOT_FOUND";

function describe(error: unknown): string {
  const status = error instanceof ApiError ? error.status : undefined;
  if (status === 401) return "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.";
  if (status === 403) return error instanceof ApiError && error.errorCode?.startsWith("CSRF")
    ? "Phiên làm việc cần được làm mới. Hãy tải lại trang rồi thử lại."
    : "Bạn không có quyền xóa tài liệu trong môn học này.";
  if (status === 429) return "Bạn thao tác quá nhanh. Hãy chờ một lát rồi thử lại.";
  if (status === 503) return "Dịch vụ tài liệu tạm thời không sẵn sàng. Hãy thử lại sau.";
  return "Không xóa được tài liệu. Hãy thử lại.";
}

export function DeleteDocumentSection({ scope, reference, fileName, onDeleted, api = defaultApi }: Props) {
  const { session } = useAuthSession();
  const [step, setStep] = useState<"idle" | "confirm" | "sending">("idle");
  const [error, setError] = useState("");
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  async function confirm() {
    setStep("sending");
    setError("");
    try {
      // 202 means the document already left the course and search; Document cleans up storage in the background.
      await session.withCsrf(scope.userId, csrf => api.remove(scope.tenantId, reference.courseId, reference.id, csrf));
    } catch (failure) {
      if (!alive.current) return;
      if (!gone(failure)) {
        setError(describe(failure));
        setStep("confirm");
        if (failure instanceof ApiError && failure.status === 401) session.revalidate();
        return;
      }
    }
    if (alive.current) onDeleted();
  }

  return (
    <section className="detail-section document-delete">
      <h4>Xóa tài liệu</h4>
      {step === "idle" ? (
        <Button variant="danger" icon="trash" onClick={() => setStep("confirm")}>Xóa tài liệu</Button>
      ) : (
        <div className="document-delete-confirm" role="group" aria-label="Xác nhận xóa tài liệu">
          <p>Xóa “{fileName}” cùng mọi phiên bản của nó? Trợ lý AI sẽ ngừng dùng tài liệu này ngay; tệp và dữ liệu tìm kiếm được dọn trong nền. Không thể hoàn tác.</p>
          {error && <p role="alert" className="live-notice">{error}</p>}
          <div className="live-detail-actions">
            <Button onClick={() => { setStep("idle"); setError(""); }} disabled={step === "sending"}>Hủy</Button>
            <Button variant="danger" onClick={() => void confirm()} disabled={step === "sending"}>{step === "sending" ? "Đang xóa…" : "Xác nhận xóa"}</Button>
          </div>
        </div>
      )}
    </section>
  );
}
