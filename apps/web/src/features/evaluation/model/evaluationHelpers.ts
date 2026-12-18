import { ApiError } from "../../../shared/api/apiError";
import { EvaluationError } from "../api/evaluationApi";
import type { CaseStatus, ExpectedSource, QuestionInput, RunStatus } from "../api/evaluationApi.types";

export const EVAL_LIMITS = {
  setNameMax: 120,
  questionsMax: 50,
  questionMax: 4000,
  referenceAnswerMax: 8000,
  evidenceMax: 2000,
  expectedSourcesMax: 20,
  sourceIdMax: 128,
} as const;

export const TERMINAL_RUN_STATUSES: ReadonlySet<RunStatus> = new Set([
  "completed",
  "completed_with_errors",
  "cancelled",
  "interrupted",
]);

export function isTerminalRunStatus(status: RunStatus): boolean {
  return TERMINAL_RUN_STATUSES.has(status);
}

export function runStatusLabel(status: RunStatus): string {
  switch (status) {
    case "queued":
      return "Đang chờ bước kế tiếp";
    case "running":
      return "Đang chạy";
    case "completed":
      return "Hoàn thành";
    case "completed_with_errors":
      return "Hoàn thành (có lỗi kỹ thuật)";
    case "cancelled":
      return "Đã hủy";
    case "interrupted":
      return "Bị gián đoạn";
  }
}

export function caseStatusLabel(status: CaseStatus): string {
  switch (status) {
    case "pending":
      return "Chờ chạy";
    case "answered":
      return "Đã trả lời";
    case "insufficient_evidence":
      return "Từ chối (thiếu bằng chứng)";
    case "error":
      return "Lỗi kỹ thuật";
  }
}

export function formatMetricValue(value: number | null): string {
  if (value === null) return "Chưa đo được";
  return `${Math.round(value * 10) / 10}%`;
}

export function createIdempotencyKey(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^A-Za-z0-9._:-]/g, "-").slice(0, 24) || "eval";
  const random =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `${cleanPrefix}-${random}`.slice(0, 128);
}

export interface SetDraftValidationResult {
  ok: true;
  name: string;
  courseId: string;
  questions: QuestionInput[];
}

export interface SetDraftValidationError {
  ok: false;
  message: string;
}

export function validateSetDraft(input: {
  name: string;
  courseId: string;
  questions: QuestionInput[];
  requireCourse?: boolean;
}): SetDraftValidationResult | SetDraftValidationError {
  const name = input.name.trim();
  if (!name) return { ok: false, message: "Nhập tên bộ đánh giá để tiếp tục." };
  if (name.length > EVAL_LIMITS.setNameMax) {
    return { ok: false, message: `Tên bộ đánh giá tối đa ${EVAL_LIMITS.setNameMax} ký tự.` };
  }
  const courseId = input.courseId.trim();
  if (input.requireCourse && !/^[a-f0-9]{24}$/.test(courseId)) {
    return { ok: false, message: "Chọn một môn học hợp lệ cho bộ đánh giá." };
  }
  if (input.questions.length > EVAL_LIMITS.questionsMax) {
    return { ok: false, message: `Mỗi bộ đánh giá tối đa ${EVAL_LIMITS.questionsMax} câu hỏi.` };
  }
  const normalized: QuestionInput[] = [];
  for (let i = 0; i < input.questions.length; i += 1) {
    const raw = input.questions[i];
    const index = i + 1;
    const question = raw.question.trim();
    const referenceAnswer = raw.referenceAnswer.trim();
    const evidence = raw.evidence.trim();
    if (!question) return { ok: false, message: `Câu hỏi #${index}: nội dung câu hỏi không được để trống.` };
    if (question.length > EVAL_LIMITS.questionMax) {
      return { ok: false, message: `Câu hỏi #${index}: tối đa ${EVAL_LIMITS.questionMax} ký tự.` };
    }
    if (!referenceAnswer) {
      return { ok: false, message: `Câu hỏi #${index}: đáp án tham chiếu không được để trống.` };
    }
    if (referenceAnswer.length > EVAL_LIMITS.referenceAnswerMax) {
      return { ok: false, message: `Câu hỏi #${index}: đáp án tham chiếu tối đa ${EVAL_LIMITS.referenceAnswerMax} ký tự.` };
    }
    if (evidence.length > EVAL_LIMITS.evidenceMax) {
      return { ok: false, message: `Câu hỏi #${index}: mô tả bằng chứng tối đa ${EVAL_LIMITS.evidenceMax} ký tự.` };
    }
    if (raw.expectedSources.length > EVAL_LIMITS.expectedSourcesMax) {
      return {
        ok: false,
        message: `Câu hỏi #${index}: tối đa ${EVAL_LIMITS.expectedSourcesMax} nguồn kỳ vọng.`,
      };
    }
    const seen = new Set<string>();
    const expectedSources: ExpectedSource[] = [];
    for (let s = 0; s < raw.expectedSources.length; s += 1) {
      const src = raw.expectedSources[s];
      const documentId = src.documentId.trim();
      const chunkId = src.chunkId?.trim() ? src.chunkId.trim() : null;
      if (!documentId) {
        return { ok: false, message: `Câu hỏi #${index}, nguồn #${s + 1}: cần nhập mã tài liệu (documentId).` };
      }
      if (documentId.length > EVAL_LIMITS.sourceIdMax || (chunkId && chunkId.length > EVAL_LIMITS.sourceIdMax)) {
        return {
          ok: false,
          message: `Câu hỏi #${index}, nguồn #${s + 1}: mã tài liệu/chunk tối đa ${EVAL_LIMITS.sourceIdMax} ký tự.`,
        };
      }
      const key = `${documentId}\u0000${chunkId ?? ""}`;
      if (seen.has(key)) {
        return { ok: false, message: `Câu hỏi #${index}: nguồn kỳ vọng bị trùng (${documentId}).` };
      }
      seen.add(key);
      expectedSources.push({ documentId, chunkId });
    }
    normalized.push({
      ...(raw.id ? { id: raw.id } : {}),
      question,
      referenceAnswer,
      evidence,
      answerable: raw.answerable,
      expectedSources,
    });
  }
  return { ok: true, name, courseId, questions: normalized };
}

export interface MappedEvaluationError {
  message: string;
  expired: boolean;
  conflict: boolean;
  featureDisabled: boolean;
  retryAt?: number;
}

export function mapEvaluationError(error: unknown, fallback = "Thao tác đánh giá không thành công. Vui lòng thử lại."): MappedEvaluationError {
  const retryAt = error instanceof EvaluationError ? error.retryAt : undefined;
  if (!(error instanceof ApiError)) {
    return { message: fallback, expired: false, conflict: false, featureDisabled: false, retryAt };
  }
  if (error.kind === "aborted") {
    return { message: "Yêu cầu đã được dừng.", expired: false, conflict: false, featureDisabled: false };
  }
  if (error.kind === "api" && error.status === 401 && error.errorCode === "SESSION_INVALID") {
    return {
      message: "Phiên đăng nhập đã hết hạn. Đang kiểm tra lại phiên…",
      expired: true,
      conflict: false,
      featureDisabled: false,
    };
  }
  if (error.errorCode === "FEATURE_DISABLED") {
    return {
      message: "Chức năng Đánh giá AI chưa được bật trên máy chủ.",
      expired: false,
      conflict: false,
      featureDisabled: true,
    };
  }
  if (error.errorCode === "EVALUATION_CASE_BUDGET_EXCEEDED" || error.status === 429) {
    return {
      message: "Đã vượt hạn mức số câu đánh giá trong ngày hoặc giới hạn tần suất. Vui lòng chờ trước khi tiếp tục.",
      expired: false,
      conflict: false,
      featureDisabled: false,
      retryAt,
    };
  }
  if (error.status === 403 || error.errorCode === "ACCESS_DENIED") {
    return {
      message: "Bạn không có quyền thực hiện thao tác đánh giá này (cần quyền quản trị tổ chức hoặc giảng viên phụ trách môn học).",
      expired: false,
      conflict: false,
      featureDisabled: false,
    };
  }
  if (error.status === 404 || error.errorCode === "RESOURCE_NOT_FOUND") {
    return {
      message: "Không tìm thấy bộ đánh giá hoặc lần chạy trong phạm vi hiện tại.",
      expired: false,
      conflict: false,
      featureDisabled: false,
    };
  }
  if (error.status === 409 || error.errorCode === "CONFLICT") {
    return {
      message: "Dữ liệu đã thay đổi hoặc đang có lần chạy khác hoạt động cho môn học này. Hãy tải lại để đồng bộ.",
      expired: false,
      conflict: true,
      featureDisabled: false,
    };
  }
  if (error.status === 400 || error.errorCode === "VALIDATION_FAILED") {
    return {
      message: error.message || "Dữ liệu gửi lên chưa hợp lệ. Hãy kiểm tra lại các trường bắt buộc.",
      expired: false,
      conflict: false,
      featureDisabled: false,
    };
  }
  if (error.status === 503 || error.status === 504 || error.errorCode === "DEPENDENCY_UNAVAILABLE") {
    return {
      message: "Dịch vụ đánh giá hoặc mô hình tạm thời chưa khả dụng. Phiên đăng nhập của bạn vẫn được giữ.",
      expired: false,
      conflict: false,
      featureDisabled: false,
      retryAt,
    };
  }
  if (error.kind === "network") {
    return {
      message: "Không thể kết nối đến dịch vụ đánh giá. Vui lòng kiểm tra mạng và thử lại.",
      expired: false,
      conflict: false,
      featureDisabled: false,
    };
  }
  if (error.kind === "invalid-response") {
    return {
      message: "Dữ liệu phản hồi từ dịch vụ đánh giá không đúng định dạng hợp đồng.",
      expired: false,
      conflict: false,
      featureDisabled: false,
    };
  }
  return { message: fallback, expired: false, conflict: false, featureDisabled: false, retryAt };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
