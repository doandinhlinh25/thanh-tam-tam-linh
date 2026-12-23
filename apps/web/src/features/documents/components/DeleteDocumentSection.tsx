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
  /** Called as soon as Document accepts, even if the panel is closed before cleanup is reported. */
  onAccepted?: () => void;
  api?: CourseDeletionApi;
  pollMs?: number;
}

/** Progress reads that may fail in a row, and reads in total, before the panel stops asking. */
const MAX_FAILURES = 3, MAX_POLLS = 40;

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

export function DeleteDocumentSection({ scope, reference, fileName, onDeleted, onAccepted, api = defaultApi, pollMs = 3000 }: Props) {
  const { session } = useAuthSession();
  const [step, setStep] = useState<"idle" | "confirm" | "sending" | "cleaning" | "stalled">("idle");
  const [error, setError] = useState("");
  const alive = useRef(true);
  // Set again on every mount: StrictMode mounts, cleans up and mounts once more.
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const finish = () => { if (alive.current) onDeleted(); };

  // The document has already left the course and search; this only follows the storage cleanup.
  useEffect(() => {
    if (step !== "cleaning") return;
    let polls = 0, failures = 0, busy = false;
    const done = () => { window.clearInterval(timer); finish(); };
    const timer = window.setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const next = await session.withCsrf(scope.userId, csrf => api.progress(scope.tenantId, reference.courseId, reference.id, csrf));
        if (!alive.current) return;
        failures = 0;
        if (next.status === "DELETED" && next.cleanupStatus === "DONE") return done();
      } catch (failure) {
        if (!alive.current) return;
        // The deletion was accepted; a refused progress read cannot change that, so close as usual.
        // Document still answers 403 here when the browser omits Origin on this GET.
        if (gone(failure) || (failure instanceof ApiError && failure.status === 403)) return done();
        failures += 1;
      } finally {
        busy = false;
        polls += 1;
      }
      if (alive.current && (failures >= MAX_FAILURES || polls >= MAX_POLLS)) setStep("stalled");
    }, pollMs);
    return () => window.clearInterval(timer);
  }, [step]);

  async function confirm() {
    setStep("sending");
    setError("");
    try {
      const accepted = await session.withCsrf(scope.userId, csrf => api.remove(scope.tenantId, reference.courseId, reference.id, csrf));
      onAccepted?.();
      if (!alive.current) return;
      if (accepted.status !== "DELETED" || accepted.cleanupStatus !== "DONE") { setStep("cleaning"); return; }
    } catch (failure) {
      if (!alive.current) return;
      if (!gone(failure)) {
        setError(describe(failure));
        setStep("confirm");
        if (failure instanceof ApiError && failure.status === 401) session.revalidate();
        return;
      }
    }
    finish();
  }

  return (
    <section className="detail-section document-delete">
      <h4>Xóa tài liệu</h4>
      {step === "cleaning" || step === "stalled" ? (
        <div className="document-delete-confirm">
          <p role="status">Đã xóa khỏi môn học và trợ lý AI. {step === "cleaning" ? "Đang dọn tệp và dữ liệu tìm kiếm…" : "Tệp còn lại sẽ được dọn trong nền."}</p>
          <div className="live-detail-actions"><Button onClick={finish}>Đóng</Button></div>
        </div>
      ) : step === "idle" ? (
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
