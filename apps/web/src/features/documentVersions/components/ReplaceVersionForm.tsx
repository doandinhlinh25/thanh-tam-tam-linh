import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Button } from "../../../shared/ui/Primitives";
import { formatBytes } from "../../workspace/model/readQueries";
import {
  createVersionIdempotencyKey,
  fileFingerprint,
  validateVersionPdf,
  type VersionErrorPresentation,
} from "../model/validation";
import { VersionErrorBanner } from "./VersionErrorBanner";

interface ReplaceVersionFormProps {
  expectedVersion: number;
  submitting: boolean;
  error: VersionErrorPresentation | null;
  onSubmit: (file: File, expectedVersion: number, idempotencyKey: string) => Promise<void>;
  onCancel: () => void;
  onRefreshVersions: () => void;
  onClearError: () => void;
}

export function ReplaceVersionForm({
  expectedVersion,
  submitting,
  error,
  onSubmit,
  onCancel,
  onRefreshVersions,
  onClearError,
}: ReplaceVersionFormProps) {
  const [file, setFile] = useState<File | null>(null);
  const [clientError, setClientError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);
  const intentRef = useRef<{ fingerprint: string; key: string } | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    onClearError();
    setClientError(null);
    const selected = event.target.files?.[0] ?? null;
    setFile(selected);
    intentRef.current = null;
  }

  async function submitInternal() {
    if (busyRef.current || submitting) return;
    busyRef.current = true;
    try {
      setClientError(null);
      const problem = await validateVersionPdf(file);
      if (problem || !file) {
        setClientError(problem ?? "Vui lòng chọn một tệp PDF hợp lệ.");
        return;
      }

      const fingerprint = `${expectedVersion}:${fileFingerprint(file)}`;
      if (!intentRef.current || intentRef.current.fingerprint !== fingerprint || error?.rotateIdempotencyKey) {
        intentRef.current = {
          fingerprint,
          key: createVersionIdempotencyKey("replace"),
        };
      }

      await onSubmit(file, expectedVersion, intentRef.current.key);
      // Clear selection and rotate key after successful acceptance/submission.
      intentRef.current = null;
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
    } catch {
      // Error state is handled by parent; keep intentRef unless parent signals rotation.
    } finally {
      busyRef.current = false;
    }
  }

  function handleFormSubmit(event: FormEvent) {
    event.preventDefault();
    void submitInternal();
  }

  return (
    <form className="doc-versions-replace-form" onSubmit={handleFormSubmit} noValidate aria-label="Thay thế tệp PDF phiên bản mới">
      <div>
        <strong>Thay thế PDF (từ phiên bản hiện tại v{expectedVersion})</strong>
        <p className="muted-copy">
          Chỉ chấp nhận 1 tệp PDF hợp lệ (%PDF-, tối đa 10 MiB). Hệ thống sẽ tạo phiên bản mới tăng dần và đưa vào hàng đợi xử lý.
        </p>
      </div>

      <div className="doc-versions-form-row">
        <label htmlFor="doc-version-replace-file">Chọn tệp PDF mới</label>
        <input
          ref={inputRef}
          id="doc-version-replace-file"
          type="file"
          accept=".pdf,application/pdf"
          disabled={submitting}
          onChange={handleFileChange}
        />
      </div>

      {file && (
        <p className="muted-copy">
          Đã chọn: <strong>{file.name}</strong> ({formatBytes(file.size)}) · Phiên bản kỳ vọng (CAS): <strong>v{expectedVersion}</strong>
        </p>
      )}

      {clientError && (
        <p className="live-notice" role="alert">
          {clientError}
        </p>
      )}

      {error && (
        <VersionErrorBanner
          error={error}
          onRetry={() => void submitInternal()}
          onRefreshVersions={onRefreshVersions}
          retryLabel="Gửi lại tệp PDF"
        />
      )}

      <div className="doc-versions-actions">
        <Button type="submit" variant="primary" disabled={submitting || !file}>
          {submitting ? "Đang tải lên phiên bản mới…" : "Xác nhận thay thế PDF"}
        </Button>
        <Button type="button" variant="ghost" disabled={submitting} onClick={onCancel}>
          Hủy
        </Button>
      </div>
    </form>
  );
}
