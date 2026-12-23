import { useEffect, useRef, useState, type FormEvent } from "react";
import type { CourseSummary } from "../../workspace/api/workspaceApi.types";
import { Button, Modal, SelectField } from "../../../shared/ui/Primitives";
import type { CreateSetInput, ExpectedSource, QuestionInput, SetView, UpdateSetInput } from "../api/evaluationApi.types";
import {
  createIdempotencyKey,
  EVAL_LIMITS,
  mapEvaluationError,
  validateSetDraft,
} from "../model/evaluationHelpers";

interface DraftQuestion extends QuestionInput {
  localKey: string;
}

function makeEmptyQuestion(seed: number): DraftQuestion {
  return {
    localKey: `q-${seed}-${Date.now().toString(36)}`,
    id: null,
    question: "",
    referenceAnswer: "",
    evidence: "",
    answerable: true,
    expectedSources: [],
  };
}

function toDraftQuestions(set?: SetView): DraftQuestion[] {
  if (!set) return [makeEmptyQuestion(1)];
  return set.questions.map((q, index) => ({
    localKey: q.id ?? `existing-${index}`,
    id: q.id ?? null,
    question: q.question,
    referenceAnswer: q.referenceAnswer,
    evidence: q.evidence,
    answerable: q.answerable,
    expectedSources: q.expectedSources.map((src) => ({ documentId: src.documentId, chunkId: src.chunkId })),
  }));
}

export function EvaluationSetModal({
  open,
  mode,
  courses,
  defaultCourseId,
  initialSet,
  onClose,
  onCreate,
  onUpdate,
  onReloadSet,
  onSessionExpired,
}: {
  open: boolean;
  mode: "create" | "edit";
  courses: CourseSummary[];
  defaultCourseId: string;
  initialSet?: SetView;
  onClose: () => void;
  onCreate: (input: CreateSetInput, idempotencyKey: string) => Promise<void>;
  onUpdate: (setId: string, input: UpdateSetInput) => Promise<void>;
  onReloadSet?: () => Promise<void>;
  onSessionExpired: () => void;
}) {
  const [name, setName] = useState("");
  const [courseId, setCourseId] = useState("");
  const [questions, setQuestions] = useState<DraftQuestion[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [isConflict, setIsConflict] = useState(false);
  const idempotencyKeyRef = useRef<string | null>(null);
  const nextSeedRef = useRef(2);

  const firstCourseId = courses[0]?.id ?? "";

  useEffect(() => {
    if (!open) return;
    setName(mode === "edit" && initialSet ? initialSet.name : "");
    setCourseId(mode === "edit" && initialSet ? initialSet.courseId : defaultCourseId || firstCourseId);
    setQuestions(mode === "edit" && initialSet ? toDraftQuestions(initialSet) : [makeEmptyQuestion(1)]);
    setErrorMessage("");
    setIsConflict(false);
    idempotencyKeyRef.current = null;
  }, [open, mode, initialSet, defaultCourseId, firstCourseId]);

  const markDirty = () => {
    idempotencyKeyRef.current = null;
    if (errorMessage) setErrorMessage("");
    if (isConflict) setIsConflict(false);
  };

  const updateQuestion = (index: number, patch: Partial<DraftQuestion>) => {
    markDirty();
    setQuestions((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const addQuestion = () => {
    if (questions.length >= EVAL_LIMITS.questionsMax) return;
    markDirty();
    nextSeedRef.current += 1;
    setQuestions((prev) => [...prev, makeEmptyQuestion(nextSeedRef.current)]);
  };

  const removeQuestion = (index: number) => {
    markDirty();
    setQuestions((prev) => prev.filter((_, i) => i !== index));
  };

  const addExpectedSource = (qIndex: number) => {
    const current = questions[qIndex];
    if (!current || current.expectedSources.length >= EVAL_LIMITS.expectedSourcesMax) return;
    updateQuestion(qIndex, {
      expectedSources: [...current.expectedSources, { documentId: "", chunkId: null }],
    });
  };

  const updateExpectedSource = (qIndex: number, sIndex: number, patch: Partial<ExpectedSource>) => {
    const current = questions[qIndex];
    if (!current) return;
    updateQuestion(qIndex, {
      expectedSources: current.expectedSources.map((src, i) => (i === sIndex ? { ...src, ...patch } : src)),
    });
  };

  const removeExpectedSource = (qIndex: number, sIndex: number) => {
    const current = questions[qIndex];
    if (!current) return;
    updateQuestion(qIndex, {
      expectedSources: current.expectedSources.filter((_, i) => i !== sIndex),
    });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const validated = validateSetDraft({
      name,
      courseId,
      questions,
      requireCourse: mode === "create",
    });
    if (!validated.ok) {
      setErrorMessage(validated.message);
      return;
    }

    setSubmitting(true);
    setErrorMessage("");
    setIsConflict(false);
    try {
      if (mode === "create") {
        if (!idempotencyKeyRef.current) {
          idempotencyKeyRef.current = createIdempotencyKey("eval-set");
        }
        await onCreate(
          {
            name: validated.name,
            courseId: validated.courseId,
            questions: validated.questions,
          },
          idempotencyKeyRef.current,
        );
      } else if (initialSet) {
        await onUpdate(initialSet.id, {
          revision: initialSet.revision,
          name: validated.name,
          questions: validated.questions,
        });
      }
      idempotencyKeyRef.current = null;
      onClose();
    } catch (error) {
      const mapped = mapEvaluationError(error);
      if (mapped.expired) onSessionExpired();
      setErrorMessage(mapped.message);
      setIsConflict(mapped.conflict);
    } finally {
      setSubmitting(false);
    }
  };

  const courseName = courses.find((c) => c.id === courseId);

  return (
    <Modal
      open={open}
      size="large"
      title={mode === "create" ? "Tạo bộ đánh giá mới" : `Chỉnh sửa bộ đánh giá (rev ${initialSet?.revision ?? 1})`}
      description={
        mode === "create"
          ? "Tạo bộ câu hỏi đánh giá gắn với một môn học. Tối đa 50 câu hỏi."
          : "Cập nhật tên hoặc danh sách câu hỏi. Hệ thống dùng kiểm soát phiên bản (revision CAS)."
      }
      onClose={() => {
        if (!submitting) onClose();
      }}
    >
      <form className="form-stack eval-set-form" onSubmit={handleSubmit} noValidate>
        <div className="eval-form-row">
          <div>
            <label className="field-label" htmlFor="eval-set-name">
              Tên bộ đánh giá <span className="required-mark">*</span>
            </label>
            <input
              id="eval-set-name"
              className="form-control"
              value={name}
              maxLength={EVAL_LIMITS.setNameMax}
              onChange={(event) => {
                markDirty();
                setName(event.target.value);
              }}
              placeholder="Ví dụ: Bộ đánh giá Giải tích 1 - Giữa kỳ"
              required
              disabled={submitting}
            />
          </div>

          <div>
            <label className="field-label" htmlFor="eval-set-course">
              Môn học <span className="required-mark">*</span>
            </label>
            {mode === "create" ? (
              <SelectField
                id="eval-set-course"
                value={courseId}
                onChange={(event) => {
                  markDirty();
                  setCourseId(event.target.value);
                }}
                disabled={submitting || courses.length === 0}
              >
                <option value="" disabled>Chọn môn học</option>
                {courses.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.code} · {course.name}
                  </option>
                ))}
              </SelectField>
            ) : (
              <input
                id="eval-set-course"
                className="form-control"
                value={courseName ? `${courseName.code} · ${courseName.name}` : courseId}
                readOnly
                disabled
              />
            )}
          </div>
        </div>

        <div className="eval-questions-header">
          <strong>
            Danh sách câu hỏi ({questions.length}/{EVAL_LIMITS.questionsMax})
          </strong>
          <Button
            type="button"
            icon="plus"
            disabled={submitting || questions.length >= EVAL_LIMITS.questionsMax}
            onClick={addQuestion}
          >
            Thêm câu hỏi
          </Button>
        </div>

        <div className="eval-questions-list">
          {questions.length === 0 && (
            <p className="muted-copy">Chưa có câu hỏi nào. Bạn có thể lưu bộ rỗng hoặc thêm câu hỏi ngay.</p>
          )}
          {questions.map((item, qIndex) => (
            <fieldset key={item.localKey} className="eval-question-editor">
              <legend>
                Câu hỏi #{qIndex + 1} {item.id ? `(ID: ${item.id.slice(0, 12)}…)` : "(mới)"}
              </legend>
              <div className="eval-question-editor-top">
                <label className="field-label" htmlFor={`eval-q-text-${qIndex}`}>
                  Nội dung câu hỏi <span className="required-mark">*</span>
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={submitting}
                  onClick={() => removeQuestion(qIndex)}
                  aria-label={`Xóa câu hỏi #${qIndex + 1}`}
                >
                  Xóa câu
                </Button>
              </div>
              <textarea
                id={`eval-q-text-${qIndex}`}
                className="form-control textarea-control"
                value={item.question}
                maxLength={EVAL_LIMITS.questionMax}
                onChange={(event) => updateQuestion(qIndex, { question: event.target.value })}
                placeholder="Nhập câu hỏi cần đánh giá"
                required
                disabled={submitting}
              />

              <label className="field-label" htmlFor={`eval-q-answer-${qIndex}`}>
                Đáp án tham chiếu <span className="required-mark">*</span>
              </label>
              <textarea
                id={`eval-q-answer-${qIndex}`}
                className="form-control textarea-control"
                value={item.referenceAnswer}
                maxLength={EVAL_LIMITS.referenceAnswerMax}
                onChange={(event) => updateQuestion(qIndex, { referenceAnswer: event.target.value })}
                placeholder="Nhập đáp án chuẩn để tính Token F1"
                required
                disabled={submitting}
              />

              <div className="eval-form-row">
                <div>
                  <label className="field-label" htmlFor={`eval-q-evidence-${qIndex}`}>
                    Ghi chú bằng chứng kỳ vọng
                  </label>
                  <input
                    id={`eval-q-evidence-${qIndex}`}
                    className="form-control"
                    value={item.evidence}
                    maxLength={EVAL_LIMITS.evidenceMax}
                    onChange={(event) => updateQuestion(qIndex, { evidence: event.target.value })}
                    placeholder="Ví dụ: Quy định.pdf trang 2"
                    disabled={submitting}
                  />
                </div>
                <div>
                  <span className="field-label">Khả năng trả lời từ tài liệu</span>
                  <div className="eval-radio-inline">
                    <label>
                      <input
                        type="radio"
                        name={`eval-q-answerable-${item.localKey}`}
                        checked={item.answerable}
                        onChange={() => updateQuestion(qIndex, { answerable: true })}
                        disabled={submitting}
                      />
                      Có thể trả lời
                    </label>
                    <label>
                      <input
                        type="radio"
                        name={`eval-q-answerable-${item.localKey}`}
                        checked={!item.answerable}
                        onChange={() => updateQuestion(qIndex, { answerable: false })}
                        disabled={submitting}
                      />
                      Cần từ chối
                    </label>
                  </div>
                </div>
              </div>

              <details className="eval-expected-sources" open={item.expectedSources.length > 0}>
                <summary>
                  Nguồn kỳ vọng tùy chọn ({item.expectedSources.length}/{EVAL_LIMITS.expectedSourcesMax}) — dùng tính Recall &amp; Citation Accuracy
                </summary>
                <div className="eval-expected-sources-body">
                  {item.expectedSources.map((src, sIndex) => (
                    <div key={`${item.localKey}-src-${sIndex}`} className="eval-source-row">
                      <input
                        className="form-control"
                        aria-label={`Câu hỏi #${qIndex + 1} mã tài liệu #${sIndex + 1}`}
                        placeholder="documentId (bắt buộc)"
                        value={src.documentId}
                        maxLength={EVAL_LIMITS.sourceIdMax}
                        onChange={(event) =>
                          updateExpectedSource(qIndex, sIndex, { documentId: event.target.value })
                        }
                        disabled={submitting}
                      />
                      <input
                        className="form-control"
                        aria-label={`Câu hỏi #${qIndex + 1} mã chunk #${sIndex + 1}`}
                        placeholder="chunkId (tùy chọn)"
                        value={src.chunkId ?? ""}
                        maxLength={EVAL_LIMITS.sourceIdMax}
                        onChange={(event) =>
                          updateExpectedSource(qIndex, sIndex, { chunkId: event.target.value || null })
                        }
                        disabled={submitting}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={submitting}
                        onClick={() => removeExpectedSource(qIndex, sIndex)}
                        aria-label={`Xóa nguồn #${sIndex + 1} của câu hỏi #${qIndex + 1}`}
                      >
                        Xóa
                      </Button>
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="ghost"
                    icon="plus"
                    disabled={submitting || item.expectedSources.length >= EVAL_LIMITS.expectedSourcesMax}
                    onClick={() => addExpectedSource(qIndex)}
                  >
                    Thêm nguồn kỳ vọng
                  </Button>
                </div>
              </details>
            </fieldset>
          ))}
        </div>

        {errorMessage && (
          <div className="eval-form-alert" role="alert">
            <p>{errorMessage}</p>
            {isConflict && mode === "edit" && onReloadSet && (
              <Button
                type="button"
                variant="secondary"
                disabled={submitting}
                onClick={() => {
                  void onReloadSet();
                }}
              >
                Tải lại bộ đánh giá
              </Button>
            )}
          </div>
        )}

        <div className="modal-footer">
          <Button type="button" disabled={submitting} onClick={onClose}>
            Hủy
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting
              ? "Đang lưu…"
              : mode === "create"
                ? "Tạo bộ đánh giá"
                : "Lưu thay đổi"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
