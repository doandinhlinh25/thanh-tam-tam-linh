import { useLayoutEffect, useRef } from "react";
import { Button } from "../../../shared/ui/Primitives";
import { RetryAction } from "../../auth/components/RetryAction";
import { WorkspaceError } from "../../workspace/api/workspaceRequest";
import { formatInstant } from "../../workspace/model/readQueries";
import { problem, type Removal } from "../model/library";

interface Props {
  entry: Removal;
  onCheck: () => Promise<void>;
  onConfirm: () => void;
}
export function RemovalNotice({ entry, onCheck, onConfirm }: Props) {
  const { fileName, result, checking, error } = entry;
  const deadline = error instanceof WorkspaceError ? error.retryAt : undefined;
  const done = result && !result.pending;
  const statusRef = useRef<HTMLParagraphElement>(null);
  const requested = useRef(false);
  useLayoutEffect(() => {
    // The check action disappears on completion. Keep keyboard focus on its result.
    if (requested.current && !checking) {
      if (done && document.activeElement === document.body) statusRef.current?.focus();
      requested.current = false;
    }
  }, [done, checking]);
  const status = done ? "Đã dọn bản gốc."
    : result?.blocked ? "Đã gỡ khỏi thư viện. Chưa dọn được bản gốc. Vui lòng liên hệ hỗ trợ."
    : result ? "Đã gỡ khỏi thư viện. Hệ thống đang dọn bản gốc."
    : checking ? "Đang xác minh yêu cầu xóa…" : "Chưa xác nhận được kết quả xóa.";
  const message = fileName + " · " + status;
  return <div className="personal-notice">
    <p role="status" tabIndex={-1} ref={statusRef} aria-label={done ? message : undefined}>{message}</p>
    {result?.pending && result.nextRetryAt && <p>Hệ thống sẽ thử dọn lại lúc {formatInstant(result.nextRetryAt)}.</p>}
    {!!error && <p role="alert">{problem(error)}</p>}
    {!checking && !done && <div className="personal-actions">
      <RetryAction retryAt={deadline} onRetry={() => { requested.current = true; return onCheck(); }}>Kiểm tra dọn tệp</RetryAction>
      {!result && !deadline && <Button variant="danger" onClick={onConfirm}>Yêu cầu xóa lại</Button>}
    </div>}
  </div>;
}
