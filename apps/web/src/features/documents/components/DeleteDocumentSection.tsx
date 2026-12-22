import { useEffect, useRef, useState } from "react";
import { ApiError } from "../../../shared/api/apiError";
import { Button } from "../../../shared/ui/Primitives";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import type { DocumentReference, Scope } from "../../workspace/api/workspaceApi.types";
import { courseDeletionApi as defaultApi, type CourseDeletion, type CourseDeletionApi } from "../api/courseDeletionApi";

interface Props {
  scope: Scope;
  reference: DocumentReference;
  fileName: string;
  /** Called once the document is gone from the course, so lists can refresh and the panel can close. */
  onDeleted: () => void;
  api?: CourseDeletionApi;
  pollMs?: number;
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

export function DeleteDocumentSection({ scope, reference, fileName, onDeleted, api = defaultApi, pollMs = 3000 }: Props) {
  const { session } = useAuthSession();
  const [step, setStep] = useState<"idle" | "confirm" | "sending" | "cleaning">("idle");
  const [deletion, setDeletion] = useState<CourseDeletion | null>(null);
  const [error, setError] = useState("");
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const finish = () => { if (alive.current) onDeleted(); };

  // The document leaves search on acceptance; storage and vectors are cleaned up afterwards.
  useEffect(() => {
    if (step !== "cleaning") return;
    const timer = window.setInterval(async () => {
      try {
        const next = await session.withCsrf(scope.userId, csrf => api.progress(scope.tenantId, reference.courseId, reference.id, csrf));
        if (!alive.current) return;
        setDeletion(next);
        if (next.status === "DELETED" && next.cleanupStatus === "DONE") finish();
      } catch (failure) {
        if (gone(failure)) finish();
        // Other read failures keep polling; the deletion itself was already accepted.
      }
    }, pollMs);
    return () => window.clearInterval(timer);
  }, [step]);

  async function confirm() {
    setStep("sending");
    setError("");
    try {
      const accepted = await session.withCsrf(scope.userId, csrf => api.remove(scope.tenantId, reference.courseId, reference.id, csrf));
      if (!alive.current) return;
      setDeletion(accepted);
      if (accepted.status === "DELETED" && accepted.cleanupStatus === "DONE") finish();
      else setStep("cleaning");
    } catch (failure) {
      if (!alive.current) return;
      if (gone(failure)) { finish(); return; }
      setError(describe(failure));
      setStep("confirm");
      if (failure instanceof ApiError && failure.status === 401) session.revalidate();
    }
  }

  return (
    <section className="detail-section document-delete">
      <h4>Xóa tài liệu</h4>
      {step === "idle" && (
        <Button variant="danger" icon="trash" onClick={() => setStep("confirm")}>Xóa tài liệu</Button>
      )}
      {(step === "confirm" || step === "sending") && (
        <div className="document-delete-confirm" role="group" aria-label="Xác nhận xóa tài liệu">
          <p>Xóa “{fileName}” cùng mọi phiên bản của nó? Trợ lý AI sẽ ngừng dùng tài liệu này ngay, rồi hệ thống dọn tệp và dữ liệu tìm kiếm. Không thể hoàn tác.</p>
          {error && <p role="alert" className="live-notice">{error}</p>}
          <div className="live-detail-actions">
            <Button onClick={() => { setStep("idle"); setError(""); }} disabled={step === "sending"}>Hủy</Button>
            <Button variant="danger" onClick={() => void confirm()} disabled={step === "sending"}>{step === "sending" ? "Đang gửi yêu cầu…" : "Xác nhận xóa"}</Button>
          </div>
        </div>
      )}
      {step === "cleaning" && (
        <p role="status">
          Đã xóa khỏi môn học và trợ lý AI. {deletion?.cleanupStatus === "DONE" ? "Đã dọn xong." : "Đang dọn tệp và dữ liệu tìm kiếm…"}
        </p>
      )}
    </section>
  );
}
