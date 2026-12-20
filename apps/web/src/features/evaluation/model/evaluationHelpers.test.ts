import { describe, expect, it } from "vitest";
import { EvaluationError } from "../api/evaluationApi";
import {
  createIdempotencyKey,
  EVAL_LIMITS,
  formatMetricValue,
  isTerminalRunStatus,
  mapEvaluationError,
  validateSetDraft,
} from "./evaluationHelpers";
import { EVAL_COURSE_ID } from "../../../test/evaluationFixtures";

describe("evaluationHelpers", () => {
  it("generates OpenAPI-compliant Idempotency-Key values", () => {
    const key = createIdempotencyKey("eval-set");
    expect(key).toMatch(/^[A-Za-z0-9._:-]{8,128}$/);
    expect(createIdempotencyKey("eval-set")).not.toBe(key);
  });

  it("validates set draft bounds and duplicate expectedSources", () => {
    expect(validateSetDraft({ name: "  ", courseId: EVAL_COURSE_ID, questions: [], requireCourse: true })).toMatchObject({
      ok: false,
    });
    expect(validateSetDraft({ name: "Test", courseId: "bad-id", questions: [], requireCourse: true })).toMatchObject({
      ok: false,
    });
    const dup = validateSetDraft({
      name: "Test",
      courseId: EVAL_COURSE_ID,
      requireCourse: true,
      questions: [
        {
          question: "Q1?",
          referenceAnswer: "A1",
          evidence: "",
          answerable: true,
          expectedSources: [
            { documentId: "doc-1", chunkId: "c1" },
            { documentId: "doc-1", chunkId: "c1" },
          ],
        },
      ],
    });
    expect(dup.ok).toBe(false);

    const tooMany = Array.from({ length: EVAL_LIMITS.questionsMax + 1 }, (_, i) => ({
      question: `Q${i}`,
      referenceAnswer: "A",
      evidence: "",
      answerable: true,
      expectedSources: [],
    }));
    expect(validateSetDraft({ name: "Too many", courseId: EVAL_COURSE_ID, questions: tooMany }).ok).toBe(false);

    const valid = validateSetDraft({
      name: "  Bộ chuẩn  ",
      courseId: EVAL_COURSE_ID,
      requireCourse: true,
      questions: [
        {
          question: "  Hạn nộp? ",
          referenceAnswer: " 15/12 ",
          evidence: " Trang 2 ",
          answerable: true,
          expectedSources: [{ documentId: " doc-1 ", chunkId: "  " }],
        },
      ],
    });
    expect(valid).toEqual({
      ok: true,
      name: "Bộ chuẩn",
      courseId: EVAL_COURSE_ID,
      questions: [
        {
          question: "Hạn nộp?",
          referenceAnswer: "15/12",
          evidence: "Trang 2",
          answerable: true,
          expectedSources: [{ documentId: "doc-1", chunkId: null }],
        },
      ],
    });
  });

  it("maps contract errors and formats null metrics truthfully", () => {
    expect(formatMetricValue(null)).toBe("Chưa đo được");
    expect(formatMetricValue(85.54)).toBe("85.5%");
    expect(isTerminalRunStatus("queued")).toBe(false);
    expect(isTerminalRunStatus("running")).toBe(false);
    expect(isTerminalRunStatus("completed_with_errors")).toBe(true);
    expect(isTerminalRunStatus("cancelled")).toBe(true);

    expect(
      mapEvaluationError(new EvaluationError("Expired", "api", 401, "SESSION_INVALID")).expired,
    ).toBe(true);
    expect(
      mapEvaluationError(new EvaluationError("Disabled", "api", 403, "FEATURE_DISABLED")).featureDisabled,
    ).toBe(true);
    expect(
      mapEvaluationError(new EvaluationError("Conflict", "api", 409, "CONFLICT")).conflict,
    ).toBe(true);
    const budget = mapEvaluationError(
      new EvaluationError("Budget", "api", 429, "EVALUATION_CASE_BUDGET_EXCEEDED", {}, Date.now() + 30_000),
    );
    expect(budget.retryAt).toBeGreaterThan(Date.now());
  });
});
