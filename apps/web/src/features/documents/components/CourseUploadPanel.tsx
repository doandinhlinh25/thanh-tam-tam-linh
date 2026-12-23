import { formatBytes } from "../../workspace/model/readQueries";
import { Icon } from "../../../shared/ui/Icon";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Button, SelectField, StatusBadge } from "../../../shared/ui/Primitives";
import { useAuthSession } from "../../auth/model/AuthSessionProvider";
import { RetryAction } from "../../auth/components/RetryAction";
import { workspaceApi } from "../../workspace/api/workspaceApi";
import type { CourseSummary, DocumentReference, Scope, UploadedCourseDocument } from "../../workspace/api/workspaceApi.types";
import { createIdempotencyKey, describeCourseWriteError, validateCoursePdf, type WriteErrorPresentation } from "../model/coursePdfValidation";

export function CourseUploadPanel({
  scope,
  courses,
  onUploaded,
  onInspect,
  onClose,
}: {
  scope: Scope;
  courses: CourseSummary[];
  onUploaded: (document: UploadedCourseDocument) => void;
  onInspect: (reference: DocumentReference) => void;
  onClose?: () => void;
}) {
  const { session } = useAuthSession();
  const [targetCourseId, setTargetCourseId] = useState(scope.courseId ?? (courses.length === 1 ? courses[0].id : ""));
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<WriteErrorPresentation | null>(null);
  const [uploaded, setUploaded] = useState<UploadedCourseDocument | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const idempotencyKeyRef = useRef<string | null>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (scope.courseId) {
      if (targetCourseId !== scope.courseId) {
        setTargetCourseId(scope.courseId);
        idempotencyKeyRef.current = null;
      }
      return;
    }
    if (targetCourseId && !courses.some(course => course.id === targetCourseId)) {
      setTargetCourseId(courses.length === 1 ? courses[0].id : "");
      idempotencyKeyRef.current = null;
    }
  }, [scope.courseId, courses, targetCourseId]);

  useEffect(() => {
    const retryAt = serverError?.retryAt;
    if (!retryAt) return;
    const delay = retryAt - Date.now();
    if (delay <= 0) {
      setServerError(current => (current?.retryAt === retryAt ? { ...current, retryAt: undefined } : current));
      return;
    }
    const timer = window.setTimeout(() => {
      setServerError(current => (current?.retryAt === retryAt ? { ...current, retryAt: undefined } : current));
    }, delay);
    return () => window.clearTimeout(timer);
  }, [serverError?.retryAt]);

  const handleCourseChange = (next: string) => {
    setTargetCourseId(next);
    setValidationError(null);
    setServerError(null);
    idempotencyKeyRef.current = null;
  };

  const [dragging, setDragging] = useState(false);
  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => acceptFile(event.target.files?.[0] ?? null);
  const acceptFile = (file: File | null) => {
    setSelectedFile(file);
    setValidationError(null);
    setServerError(null);
    setUploaded(null);
    idempotencyKeyRef.current = null;
  };

  const hasValidCourse = Boolean(targetCourseId && courses.some(course => course.id === targetCourseId));

  const executeUpload = async () => {
    if (busyRef.current) return;
    setValidationError(null);
    setServerError(null);
    if (!hasValidCourse) {
      setValidationError("Vui lòng chọn môn học trước khi tải tài liệu lên.");
      return;
    }
    busyRef.current = true;
    setSubmitting(true);
    try {
      const validated = await validateCoursePdf(selectedFile);
      if (!mountedRef.current) return;
      if (!validated.ok) {
        setValidationError(validated.message);
        return;
      }
      const key = idempotencyKeyRef.current ?? createIdempotencyKey("upload");
      idempotencyKeyRef.current = key;
      const result = await session.withCsrf(scope.userId, csrf =>
        workspaceApi.uploadCourseDocument(scope, targetCourseId, validated.file, csrf, key),
      );
      if (!mountedRef.current) return;
      idempotencyKeyRef.current = null;
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setUploaded(result);
      onUploaded(result);
    } catch (error) {
      if (!mountedRef.current) return;
      const presented = describeCourseWriteError(error, "upload");
      if (presented.rotateKey) idempotencyKeyRef.current = null;
      setServerError(presented);
      if (presented.expired) session.revalidate();
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setSubmitting(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void executeUpload();
  };

  if (courses.length === 0) {
    return (
      <section className="panel live-upload-panel" aria-label="Tải tài liệu khóa học">
        <p className="muted-copy">Chưa có môn học khả dụng để tải tài liệu lên.</p>
      </section>
    );
  }

  return (
    <section className="panel live-upload-panel" aria-label="Tải tài liệu PDF cho môn học">
      <div className="live-upload-header">
        <div>
          <h2>Tải lên cho cả lớp</h2>
          <p id="course-upload-hint" className="muted-copy">
            PDF có lớp văn bản, tối đa 10 MB. Giảng viên và sinh viên của môn xem được; Hỏi đáp AI dùng tệp sau khi xử lý xong.
          </p>
        </div>
        {onClose && <Button variant="ghost" icon="close" onClick={onClose} disabled={submitting}>Đóng</Button>}
      </div>
      <form className="live-upload-form" onSubmit={handleSubmit} noValidate>
        <div className="live-upload-field">
          <label htmlFor="course-upload-select">Môn học đích</label>
          <SelectField
            id="course-upload-select"
            value={targetCourseId}
            disabled={submitting || Boolean(scope.courseId)}
            onChange={event => handleCourseChange(event.target.value)}
            aria-invalid={Boolean(validationError && !hasValidCourse)}
          >
            <option value="" hidden>Chọn môn học</option>
            {courses.map(course => (
              <option key={course.id} value={course.id}>{course.code} · {course.name}</option>
            ))}
          </SelectField>
        </div>
        <div className="live-upload-field">
          <label htmlFor="course-upload-file">Tệp PDF</label>
          <div className={`file-picker is-drop${selectedFile ? " has-file" : ""}${submitting ? " is-disabled" : ""}${dragging ? " is-dragging" : ""}`}
            onDragOver={event => { if (!submitting) { event.preventDefault(); setDragging(true); } }}
            onDragLeave={() => setDragging(false)}
            onDrop={event => { event.preventDefault(); setDragging(false); if (!submitting) acceptFile(event.dataTransfer.files?.[0] ?? null); }}>
            <input
              ref={fileInputRef}
              id="course-upload-file"
              className="file-picker-input"
              type="file"
              accept=".pdf,application/pdf"
              disabled={submitting}
              aria-describedby="course-upload-hint course-upload-file-name"
              aria-invalid={Boolean(validationError && hasValidCourse)}
              onChange={handleFileChange}
            />
            <span className="file-picker-button" aria-hidden="true"><Icon name="file" size={15} />{selectedFile ? "Đổi tệp" : "Chọn tệp PDF"}</span>
            <span className="file-picker-name" id="course-upload-file-name">{selectedFile ? `${selectedFile.name} · ${formatBytes(selectedFile.size)}` : "hoặc kéo thả tệp vào đây"}</span>
          </div>
        </div>
        <div className="live-upload-actions">
          <Button type="submit" variant="primary" icon="upload" disabled={submitting || Boolean(serverError?.retryAt && serverError.retryAt > Date.now())}>
            {submitting ? "Đang tải tệp lên…" : "Tải lên PDF"}
          </Button>
        </div>
      </form>
      {submitting && <p className="live-loading" role="status">Đang gửi tệp PDF qua cổng bảo mật…</p>}
      {validationError && <p className="live-notice live-error-banner" role="alert">{validationError}</p>}
      {serverError && (
        <div className="live-notice live-error-banner" role="alert">
          <p>{serverError.message}</p>
          {!serverError.expired && (
            <RetryAction retryAt={serverError.retryAt} onRetry={executeUpload}>
              Thử gửi lại
            </RetryAction>
          )}
        </div>
      )}
      {uploaded && (
        <div className="live-upload-success" role="status">
          <div className="live-upload-success-copy">
            <StatusBadge status="pending" />
            <span>
              Đã tiếp nhận <strong>{uploaded.fileName}</strong> (trạng thái {uploaded.status} — đang xếp lịch xử lý, chưa sẵn sàng).
            </span>
          </div>
          <Button variant="secondary" icon="eye" onClick={() => onInspect({ id: uploaded.documentId, courseId: uploaded.courseId })}>
            Xem chi tiết
          </Button>
        </div>
      )}
    </section>
  );
}
