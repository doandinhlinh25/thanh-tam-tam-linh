import type { RunPage, RunSummary, RunView, SetPage, SetSummary, SetView } from "../features/evaluation/api/evaluationApi.types";

export const EVAL_TENANT_ID = "507f1f77bcf86cd799439011";
export const EVAL_COURSE_ID = "507f1f77bcf86cd799439021";
export const EVAL_SET_ID = `evs-${"a".repeat(64)}`;
export const EVAL_RUN_ID = `evr-${"b".repeat(64)}`;
export const EVAL_Q1_ID = `evq-${"1".repeat(32)}`;
export const EVAL_Q2_ID = `evq-${"2".repeat(32)}`;

export function makeSetSummary(overrides: Partial<SetSummary> = {}): SetSummary {
  return {
    id: EVAL_SET_ID,
    name: "Bộ đánh giá Giải tích 1",
    tenantId: EVAL_TENANT_ID,
    courseId: EVAL_COURSE_ID,
    revision: 1,
    questionCount: 2,
    createdAt: "2026-12-18T02:00:00.000Z",
    updatedAt: "2026-12-18T02:10:00.000Z",
    ...overrides,
  };
}

export function makeSetView(overrides: Partial<SetView> = {}): SetView {
  return {
    ...makeSetSummary(),
    questions: [
      {
        id: EVAL_Q1_ID,
        question: "Hạn nộp bài tập tuần 6 là khi nào?",
        referenceAnswer: "Trước ngày 15 tháng 12.",
        evidence: "Quy định.pdf trang 2",
        answerable: true,
        expectedSources: [{ documentId: "doc-1", chunkId: "chunk-1" }],
      },
      {
        id: EVAL_Q2_ID,
        question: "Điểm thưởng thi cuối kỳ năm 2030 là bao nhiêu?",
        referenceAnswer: "Tài liệu môn học không đề cập thông tin này.",
        evidence: "Không có trong giáo trình",
        answerable: false,
        expectedSources: [],
      },
    ],
    ...overrides,
  };
}

export function makeSetPage(items: SetSummary[] = [makeSetSummary()]): SetPage {
  return {
    items,
    total: items.length,
    page: 1,
    pageSize: 20,
    totalPages: items.length === 0 ? 0 : 1,
  };
}

export function makeRunSummary(overrides: Partial<RunSummary> = {}): RunSummary {
  return {
    id: EVAL_RUN_ID,
    tenantId: EVAL_TENANT_ID,
    courseId: EVAL_COURSE_ID,
    setId: EVAL_SET_ID,
    setName: "Bộ đánh giá Giải tích 1",
    setRevision: 1,
    status: "queued",
    nextIndex: 0,
    createdAt: "2026-12-18T02:20:00.000Z",
    updatedAt: "2026-12-18T02:20:00.000Z",
    leaseExpired: false,
    executionMode: "authenticated_advance",
    progress: 0,
    summary: {
      metricVersion: "evaluation-live-v1",
      answerQualityMethod: "reference_token_f1",
      recallMethod: "expected_source_recall_at_returned_k",
      total: 2,
      completed: 0,
      technicalErrors: 0,
      values: {
        recall: null,
        answerQuality: null,
        citationAccuracy: null,
        refusalAccuracy: null,
      },
      measured: {
        recall: 0,
        answerQuality: 0,
        citationAccuracy: 0,
        refusalAccuracy: 0,
      },
    },
    ...overrides,
  };
}

export function makeRunView(overrides: Partial<RunView> = {}): RunView {
  const set = makeSetView();
  return {
    ...makeRunSummary(),
    cases: set.questions.map((question) => ({
      question,
      status: "pending" as const,
    })),
    ...overrides,
  };
}

export function makeCompletedRunView(overrides: Partial<RunView> = {}): RunView {
  const set = makeSetView();
  return makeRunView({
    status: "completed",
    nextIndex: 2,
    progress: 100,
    summary: {
      metricVersion: "evaluation-live-v1",
      answerQualityMethod: "reference_token_f1",
      recallMethod: "expected_source_recall_at_returned_k",
      total: 2,
      completed: 2,
      technicalErrors: 0,
      values: {
        recall: 100,
        answerQuality: 85.5,
        citationAccuracy: 100,
        refusalAccuracy: 100,
      },
      measured: {
        recall: 1,
        answerQuality: 1,
        citationAccuracy: 1,
        refusalAccuracy: 2,
      },
    },
    cases: [
      {
        question: set.questions[0],
        status: "answered",
        answer: "Hạn nộp là trước ngày 15 tháng 12 [1].",
        latencyMs: 1240,
        citations: [
          {
            documentId: "doc-1",
            chunkId: "chunk-1",
            documentName: "Quy định.pdf",
            pageFrom: 2,
            pageTo: 2,
          },
        ],
        retrievedSources: [
          {
            documentId: "doc-1",
            chunkId: "chunk-1",
            documentName: "Quy định.pdf",
            pageFrom: 2,
            pageTo: 2,
          },
        ],
        metrics: {
          values: {
            recall: 100,
            answerQuality: 85.5,
            citationAccuracy: 100,
            refusalAccuracy: 100,
          },
          reasons: {},
        },
      },
      {
        question: set.questions[1],
        status: "insufficient_evidence",
        answer: "Không đủ bằng chứng trong tài liệu môn học.",
        latencyMs: 890,
        citations: [],
        retrievedSources: [],
        metrics: {
          values: {
            recall: null,
            answerQuality: null,
            citationAccuracy: null,
            refusalAccuracy: 100,
          },
          reasons: {
            recall: "no_expected_sources",
            answerQuality: "refusal_not_applicable",
            citationAccuracy: "no_citations",
          },
        },
      },
    ],
    ...overrides,
  });
}

export function makeRunPage(items: RunSummary[] = [makeRunSummary()]): RunPage {
  return {
    items,
    total: items.length,
    page: 1,
    pageSize: 6,
    totalPages: items.length === 0 ? 0 : 1,
  };
}
