export interface ExpectedSource {
  documentId: string;
  chunkId: string | null;
}

export interface QuestionInput {
  id?: string | null;
  question: string;
  referenceAnswer: string;
  evidence: string;
  answerable: boolean;
  expectedSources: ExpectedSource[];
}

export interface CreateSetInput {
  name: string;
  courseId: string;
  questions: QuestionInput[];
}

export interface UpdateSetInput {
  revision: number;
  name: string;
  questions: QuestionInput[];
}

export interface SetSummary {
  id: string;
  name: string;
  tenantId: string;
  courseId: string;
  revision: number;
  questionCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SetView extends SetSummary {
  questions: QuestionInput[];
}

export interface SetPage {
  items: SetSummary[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface SetListFilters {
  page: number;
  pageSize: number;
  courseId?: string;
  q?: string;
}

export interface MetricValues {
  recall: number | null;
  answerQuality: number | null;
  citationAccuracy: number | null;
  refusalAccuracy: number | null;
}

export interface MeasuredCounts {
  recall: number;
  answerQuality: number;
  citationAccuracy: number;
  refusalAccuracy: number;
}

export interface CaseMetrics {
  values: MetricValues;
  reasons: Record<string, string>;
}

export interface RunSummaryMetrics {
  metricVersion: "evaluation-live-v1";
  answerQualityMethod: "reference_token_f1";
  recallMethod: "expected_source_recall_at_returned_k";
  total: number;
  completed: number;
  technicalErrors: number;
  values: MetricValues;
  measured: MeasuredCounts;
}

export interface EvaluationSource {
  documentId: string;
  chunkId: string;
  documentName: string;
  pageFrom: number | null;
  pageTo: number | null;
}

export type CaseStatus = "pending" | "answered" | "insufficient_evidence" | "error";

export interface EvaluationCase {
  question: QuestionInput;
  status: CaseStatus;
  answer?: string | null;
  errorCode?: string;
  metrics?: CaseMetrics;
  citations?: EvaluationSource[];
  retrievedSources?: EvaluationSource[];
  latencyMs?: number;
  runtime?: Record<string, unknown>;
}

export type RunStatus =
  | "queued"
  | "running"
  | "completed"
  | "completed_with_errors"
  | "cancelled"
  | "interrupted";

export interface RunSummary {
  id: string;
  tenantId: string;
  courseId: string;
  setId: string;
  setName: string;
  setRevision: number;
  status: RunStatus;
  nextIndex: number;
  createdAt: string;
  updatedAt: string;
  summary: RunSummaryMetrics;
  leaseExpired: boolean;
  executionMode: "authenticated_advance";
  progress: number;
}

export interface RunView extends RunSummary {
  cases: EvaluationCase[];
}

export interface RunPage {
  items: RunSummary[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface RunListFilters {
  page: number;
  pageSize: number;
  courseId?: string;
  setId?: string;
}

export type ExportFormat = "csv" | "json";

export interface ExportResult {
  blob: Blob;
  filename: string;
  contentType: string;
}
