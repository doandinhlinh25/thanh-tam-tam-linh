import { ApiError } from "../../../shared/api/apiError";
import { isAborted, sendHttp, type HttpOptions } from "../../../shared/api/httpTransport";
import type {
  CaseMetrics,
  CaseStatus,
  CreateSetInput,
  EvaluationCase,
  EvaluationSource,
  ExpectedSource,
  ExportFormat,
  ExportResult,
  MeasuredCounts,
  MetricValues,
  QuestionInput,
  RunListFilters,
  RunPage,
  RunStatus,
  RunSummary,
  RunSummaryMetrics,
  RunView,
  SetListFilters,
  SetPage,
  SetSummary,
  SetView,
  UpdateSetInput,
} from "./evaluationApi.types";

export class EvaluationError extends ApiError {
  constructor(
    message: string,
    kind: ApiError["kind"],
    status?: number,
    code?: string,
    fieldErrors: Record<string, string> = {},
    readonly retryAt?: number,
  ) {
    super(message, kind, status, code, fieldErrors);
  }
}

const OBJECT_ID_RE = /^[a-f0-9]{24}$/;
const SET_ID_RE = /^evs-[a-f0-9]{64}$/;
const RUN_ID_RE = /^evr-[a-f0-9]{64}$/;
const QUESTION_ID_RE = /^evq-[a-f0-9]{32}$/;
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;

const CASE_STATUSES: readonly CaseStatus[] = ["pending", "answered", "insufficient_evidence", "error"];
const RUN_STATUSES: readonly RunStatus[] = [
  "queued",
  "running",
  "completed",
  "completed_with_errors",
  "cancelled",
  "interrupted",
];

const invalid = (status?: number) =>
  new EvaluationError("Dữ liệu đánh giá trả về không đúng định dạng.", "invalid-response", status);

const asObject = (v: unknown, status?: number): Record<string, unknown> => {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw invalid(status);
  return v as Record<string, unknown>;
};
const asString = (v: unknown, status?: number): string => {
  if (typeof v !== "string") throw invalid(status);
  return v;
};
const asBool = (v: unknown, status?: number): boolean => {
  if (typeof v !== "boolean") throw invalid(status);
  return v;
};
const asInt = (v: unknown, min = 0, max = Number.MAX_SAFE_INTEGER, status?: number): number => {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < min || v > max) throw invalid(status);
  return v;
};
const asNumberInRange = (v: unknown, min: number, max: number, status?: number): number => {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) throw invalid(status);
  return v;
};
const asNullableMetric = (v: unknown, status?: number): number | null =>
  v === null ? null : asNumberInRange(v, 0, 100, status);
const asInstant = (v: unknown, status?: number): string => {
  const s = asString(v, status);
  if (!Number.isFinite(Date.parse(s))) throw invalid(status);
  return s;
};
const asObjectId = (v: unknown, status?: number): string => {
  const s = asString(v, status);
  if (!OBJECT_ID_RE.test(s)) throw invalid(status);
  return s;
};
const asSetId = (v: unknown, status?: number): string => {
  const s = asString(v, status);
  if (!SET_ID_RE.test(s)) throw invalid(status);
  return s;
};
const asRunId = (v: unknown, status?: number): string => {
  const s = asString(v, status);
  if (!RUN_ID_RE.test(s)) throw invalid(status);
  return s;
};
const asArray = <T>(v: unknown, decode: (item: unknown) => T, status?: number): T[] => {
  if (!Array.isArray(v)) throw invalid(status);
  return v.map(decode);
};

function parseRetryAt(header: string | null): number | undefined {
  if (!header) return undefined;
  const trimmed = header.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds) && seconds > 0) return Date.now() + seconds * 1000;
    return undefined;
  }
  const timestamp = Date.parse(trimmed);
  if (Number.isFinite(timestamp) && timestamp > Date.now()) return timestamp;
  return undefined;
}

function decodeExpectedSource(value: unknown): ExpectedSource {
  const v = asObject(value);
  const documentId = asString(v.documentId);
  const chunkId = v.chunkId === undefined || v.chunkId === null ? null : asString(v.chunkId);
  return { documentId, chunkId };
}

function decodeQuestion(value: unknown): QuestionInput {
  const v = asObject(value);
  let id: string | null = null;
  if (v.id !== undefined && v.id !== null) {
    const s = asString(v.id);
    if (!QUESTION_ID_RE.test(s)) throw invalid();
    id = s;
  }
  return {
    id,
    question: asString(v.question),
    referenceAnswer: asString(v.referenceAnswer),
    evidence: v.evidence === undefined ? "" : asString(v.evidence),
    answerable: asBool(v.answerable),
    expectedSources: v.expectedSources === undefined ? [] : asArray(v.expectedSources, decodeExpectedSource),
  };
}

function decodeSetSummary(value: unknown, expectedTenantId: string): SetSummary {
  const v = asObject(value);
  const tenantId = asObjectId(v.tenantId);
  if (tenantId !== expectedTenantId) throw invalid();
  return {
    id: asSetId(v.id),
    name: asString(v.name),
    tenantId,
    courseId: asObjectId(v.courseId),
    revision: asInt(v.revision, 1),
    questionCount: asInt(v.questionCount, 0),
    createdAt: asInstant(v.createdAt),
    updatedAt: asInstant(v.updatedAt),
  };
}

function decodeSetView(value: unknown, expectedTenantId: string, expectedSetId?: string): SetView {
  const v = asObject(value);
  const summary = decodeSetSummary(v, expectedTenantId);
  if (expectedSetId && summary.id !== expectedSetId) throw invalid();
  const questions = asArray(v.questions, decodeQuestion);
  return { ...summary, questions };
}

function decodeMetricValues(value: unknown): MetricValues {
  const v = asObject(value);
  return {
    recall: asNullableMetric(v.recall),
    answerQuality: asNullableMetric(v.answerQuality),
    citationAccuracy: asNullableMetric(v.citationAccuracy),
    refusalAccuracy: asNullableMetric(v.refusalAccuracy),
  };
}

function decodeMeasuredCounts(value: unknown): MeasuredCounts {
  const v = asObject(value);
  return {
    recall: asInt(v.recall, 0),
    answerQuality: asInt(v.answerQuality, 0),
    citationAccuracy: asInt(v.citationAccuracy, 0),
    refusalAccuracy: asInt(v.refusalAccuracy, 0),
  };
}

function decodeCaseMetrics(value: unknown): CaseMetrics {
  const v = asObject(value);
  const reasonsObj = asObject(v.reasons);
  const reasons: Record<string, string> = {};
  for (const [k, reason] of Object.entries(reasonsObj)) {
    reasons[k] = asString(reason);
  }
  return { values: decodeMetricValues(v.values), reasons };
}

function decodeSummary(value: unknown): RunSummaryMetrics {
  const v = asObject(value);
  if (
    v.metricVersion !== "evaluation-live-v1" ||
    v.answerQualityMethod !== "reference_token_f1" ||
    v.recallMethod !== "expected_source_recall_at_returned_k"
  ) {
    throw invalid();
  }
  return {
    metricVersion: "evaluation-live-v1",
    answerQualityMethod: "reference_token_f1",
    recallMethod: "expected_source_recall_at_returned_k",
    total: asInt(v.total, 0),
    completed: asInt(v.completed, 0),
    technicalErrors: asInt(v.technicalErrors, 0),
    values: decodeMetricValues(v.values),
    measured: decodeMeasuredCounts(v.measured),
  };
}

function decodeSource(value: unknown): EvaluationSource {
  const v = asObject(value);
  return {
    documentId: asString(v.documentId),
    chunkId: asString(v.chunkId),
    documentName: asString(v.documentName),
    pageFrom: v.pageFrom === null ? null : asInt(v.pageFrom, 0),
    pageTo: v.pageTo === null ? null : asInt(v.pageTo, 0),
  };
}

function decodeCase(value: unknown): EvaluationCase {
  const v = asObject(value);
  const status = asString(v.status) as CaseStatus;
  if (!CASE_STATUSES.includes(status)) throw invalid();
  const result: EvaluationCase = {
    question: decodeQuestion(v.question),
    status,
  };
  if (v.answer !== undefined) result.answer = v.answer === null ? null : asString(v.answer);
  if (v.errorCode !== undefined && v.errorCode !== null) result.errorCode = asString(v.errorCode);
  if (v.metrics !== undefined && v.metrics !== null) result.metrics = decodeCaseMetrics(v.metrics);
  if (v.citations !== undefined && v.citations !== null) result.citations = asArray(v.citations, decodeSource);
  if (v.retrievedSources !== undefined && v.retrievedSources !== null) {
    result.retrievedSources = asArray(v.retrievedSources, decodeSource);
  }
  if (v.latencyMs !== undefined && v.latencyMs !== null) result.latencyMs = asInt(v.latencyMs, 0);
  if (v.runtime !== undefined && v.runtime !== null) result.runtime = asObject(v.runtime);
  return result;
}

function decodeRunSummary(value: unknown, expectedTenantId: string): RunSummary {
  const v = asObject(value);
  const tenantId = asObjectId(v.tenantId);
  if (tenantId !== expectedTenantId) throw invalid();
  const status = asString(v.status) as RunStatus;
  if (!RUN_STATUSES.includes(status)) throw invalid();
  if (v.executionMode !== "authenticated_advance") throw invalid();
  return {
    id: asRunId(v.id),
    tenantId,
    courseId: asObjectId(v.courseId),
    setId: asSetId(v.setId),
    setName: asString(v.setName),
    setRevision: asInt(v.setRevision, 1),
    status,
    nextIndex: asInt(v.nextIndex, 0),
    createdAt: asInstant(v.createdAt),
    updatedAt: asInstant(v.updatedAt),
    summary: decodeSummary(v.summary),
    leaseExpired: asBool(v.leaseExpired),
    executionMode: "authenticated_advance",
    progress: asNumberInRange(v.progress, 0, 100),
  };
}

function decodeRunView(value: unknown, expectedTenantId: string, expectedRunId?: string): RunView {
  const v = asObject(value);
  const summary = decodeRunSummary(v, expectedTenantId);
  if (expectedRunId && summary.id !== expectedRunId) throw invalid();
  const cases = asArray(v.cases, decodeCase);
  return { ...summary, cases };
}

function extractError(payload: unknown, status: number, retryAt?: number): EvaluationError {
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const obj = payload as Record<string, unknown>;
    if (obj.successful === false && obj.error && typeof obj.error === "object" && !Array.isArray(obj.error)) {
      const err = obj.error as Record<string, unknown>;
      const code = typeof err.errorCode === "string" ? err.errorCode : typeof err.code === "string" ? err.code : undefined;
      const message =
        typeof err.errorMessage === "string"
          ? err.errorMessage
          : typeof err.message === "string"
            ? err.message
            : `Yêu cầu thất bại (HTTP ${status}).`;
      const fieldErrors: Record<string, string> = {};
      if (err.fieldErrors && typeof err.fieldErrors === "object" && !Array.isArray(err.fieldErrors)) {
        for (const [k, val] of Object.entries(err.fieldErrors as Record<string, unknown>)) {
          if (typeof val === "string") fieldErrors[k] = val;
        }
      }
      return new EvaluationError(message, "api", status, code, fieldErrors, retryAt);
    }
  }
  return new EvaluationError(`Yêu cầu thất bại (HTTP ${status}).`, "http", status, undefined, {}, retryAt);
}

function parseFilename(disposition: string | null, fallback: string): string {
  if (!disposition) return fallback;
  const match = /filename="?([A-Za-z0-9._-]+)"?/i.exec(disposition);
  return match?.[1] ?? fallback;
}

function validateIdempotencyKey(key: string): string {
  if (!IDEMPOTENCY_KEY_RE.test(key)) {
    throw new EvaluationError("Khóa chống trùng lặp (Idempotency-Key) không hợp lệ.", "invalid-response");
  }
  return key;
}

export function createEvaluationApi(options: HttpOptions = {}) {
  async function requestEnvelope(
    tenantId: string,
    path: string,
    init: RequestInit = {},
    expectedStatuses: number[] = [200],
  ): Promise<unknown> {
    const validTenant = asObjectId(tenantId);
    const headers = new Headers(init.headers);
    headers.set("X-Tenant-Id", validTenant);
    const response = await sendHttp(path, { ...init, headers }, options);
    const retryAt = parseRetryAt(response.headers.get("retry-after"));
    let payload: unknown;
    try {
      payload = await response.json();
    } catch (error) {
      if (isAborted(error, init.signal)) throw new EvaluationError("Yêu cầu đã bị hủy.", "aborted", response.status);
      if (!response.ok) {
        throw new EvaluationError(`Yêu cầu thất bại (HTTP ${response.status}).`, "http", response.status, undefined, {}, retryAt);
      }
      throw invalid(response.status);
    }
    if (!response.ok) throw extractError(payload, response.status, retryAt);
    const env = asObject(payload, response.status);
    if (env.successful === false) throw extractError(payload, response.status, retryAt);
    if (env.successful !== true || env.error !== null || !("data" in env) || !expectedStatuses.includes(response.status)) {
      throw invalid(response.status);
    }
    return env.data;
  }

  return {
    async listSets(tenantId: string, filters: SetListFilters, signal?: AbortSignal): Promise<SetPage> {
      const tid = asObjectId(tenantId);
      const params = new URLSearchParams({
        page: String(asInt(filters.page, 1, 10000)),
        pageSize: String(asInt(filters.pageSize, 1, 100)),
      });
      if (filters.courseId) params.set("courseId", asObjectId(filters.courseId));
      if (filters.q?.trim()) params.set("q", filters.q.trim().slice(0, 100));
      const v = asObject(await requestEnvelope(tid, `/api/v1/tenants/${tid}/evaluation-sets?${params}`, { signal }));
      return {
        items: asArray(v.items, (item) => decodeSetSummary(item, tid)),
        total: asInt(v.total, 0),
        page: asInt(v.page, 0),
        pageSize: asInt(v.pageSize, 0),
        totalPages: asInt(v.totalPages, 0),
      };
    },

    async getSet(tenantId: string, setId: string, signal?: AbortSignal): Promise<SetView> {
      const tid = asObjectId(tenantId);
      const sid = asSetId(setId);
      return decodeSetView(await requestEnvelope(tid, `/api/v1/tenants/${tid}/evaluation-sets/${sid}`, { signal }), tid, sid);
    },

    async createSet(
      tenantId: string,
      input: CreateSetInput,
      csrf: string,
      idempotencyKey: string,
      signal?: AbortSignal,
    ): Promise<SetView> {
      const tid = asObjectId(tenantId);
      const payload = {
        name: input.name,
        courseId: asObjectId(input.courseId),
        questions: input.questions.map((q) => ({
          question: q.question,
          referenceAnswer: q.referenceAnswer,
          evidence: q.evidence,
          answerable: q.answerable,
          expectedSources: q.expectedSources,
        })),
      };
      const data = await requestEnvelope(
        tid,
        `/api/v1/tenants/${tid}/evaluation-sets`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": csrf,
            "Idempotency-Key": validateIdempotencyKey(idempotencyKey),
          },
          body: JSON.stringify(payload),
          signal,
        },
        [201, 200],
      );
      return decodeSetView(data, tid);
    },

    async updateSet(
      tenantId: string,
      setId: string,
      input: UpdateSetInput,
      csrf: string,
      signal?: AbortSignal,
    ): Promise<SetView> {
      const tid = asObjectId(tenantId);
      const sid = asSetId(setId);
      const payload = {
        revision: asInt(input.revision, 1),
        name: input.name,
        questions: input.questions.map((q) => ({
          ...(q.id ? { id: q.id } : {}),
          question: q.question,
          referenceAnswer: q.referenceAnswer,
          evidence: q.evidence,
          answerable: q.answerable,
          expectedSources: q.expectedSources,
        })),
      };
      const data = await requestEnvelope(tid, `/api/v1/tenants/${tid}/evaluation-sets/${sid}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf,
        },
        body: JSON.stringify(payload),
        signal,
      });
      return decodeSetView(data, tid, sid);
    },

    async deleteSet(
      tenantId: string,
      setId: string,
      revision: number,
      csrf: string,
      signal?: AbortSignal,
    ): Promise<void> {
      const tid = asObjectId(tenantId);
      const sid = asSetId(setId);
      const rev = asInt(revision, 1);
      const response = await sendHttp(
        `/api/v1/tenants/${tid}/evaluation-sets/${sid}?revision=${rev}`,
        {
          method: "DELETE",
          headers: {
            "X-Tenant-Id": tid,
            "X-CSRF-Token": csrf,
          },
          signal,
        },
        options,
      );
      if (response.status === 204) return;
      const retryAt = parseRetryAt(response.headers.get("retry-after"));
      let payload: unknown;
      try {
        payload = await response.json();
      } catch (error) {
        if (isAborted(error, signal)) throw new EvaluationError("Yêu cầu đã bị hủy.", "aborted", response.status);
        throw new EvaluationError(`Yêu cầu thất bại (HTTP ${response.status}).`, "http", response.status, undefined, {}, retryAt);
      }
      throw extractError(payload, response.status, retryAt);
    },

    async startRun(
      tenantId: string,
      setId: string,
      setRevision: number,
      csrf: string,
      idempotencyKey: string,
      signal?: AbortSignal,
    ): Promise<RunView> {
      const tid = asObjectId(tenantId);
      const sid = asSetId(setId);
      const data = await requestEnvelope(
        tid,
        `/api/v1/tenants/${tid}/evaluation-sets/${sid}/runs`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": csrf,
            "Idempotency-Key": validateIdempotencyKey(idempotencyKey),
          },
          body: JSON.stringify({ setRevision: asInt(setRevision, 1) }),
          signal,
        },
        [202, 200],
      );
      return decodeRunView(data, tid);
    },

    async listRuns(tenantId: string, filters: RunListFilters, signal?: AbortSignal): Promise<RunPage> {
      const tid = asObjectId(tenantId);
      const params = new URLSearchParams({
        page: String(asInt(filters.page, 1, 10000)),
        pageSize: String(asInt(filters.pageSize, 1, 100)),
      });
      if (filters.courseId) params.set("courseId", asObjectId(filters.courseId));
      if (filters.setId) params.set("setId", asSetId(filters.setId));
      const v = asObject(await requestEnvelope(tid, `/api/v1/tenants/${tid}/evaluation-runs?${params}`, { signal }));
      return {
        items: asArray(v.items, (item) => decodeRunSummary(item, tid)),
        total: asInt(v.total, 0),
        page: asInt(v.page, 0),
        pageSize: asInt(v.pageSize, 0),
        totalPages: asInt(v.totalPages, 0),
      };
    },

    async getRun(tenantId: string, runId: string, signal?: AbortSignal): Promise<RunView> {
      const tid = asObjectId(tenantId);
      const rid = asRunId(runId);
      return decodeRunView(await requestEnvelope(tid, `/api/v1/tenants/${tid}/evaluation-runs/${rid}`, { signal }), tid, rid);
    },

    async advanceRun(
      tenantId: string,
      runId: string,
      expectedIndex: number,
      csrf: string,
      signal?: AbortSignal,
    ): Promise<RunView> {
      const tid = asObjectId(tenantId);
      const rid = asRunId(runId);
      const data = await requestEnvelope(tid, `/api/v1/tenants/${tid}/evaluation-runs/${rid}/advance`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf,
        },
        body: JSON.stringify({ expectedIndex: asInt(expectedIndex, 0, 49) }),
        signal,
      });
      return decodeRunView(data, tid, rid);
    },

    async cancelRun(tenantId: string, runId: string, csrf: string, signal?: AbortSignal): Promise<RunView> {
      const tid = asObjectId(tenantId);
      const rid = asRunId(runId);
      const data = await requestEnvelope(tid, `/api/v1/tenants/${tid}/evaluation-runs/${rid}/cancel`, {
        method: "POST",
        headers: {
          "X-CSRF-Token": csrf,
        },
        signal,
      });
      return decodeRunView(data, tid, rid);
    },

    async exportRun(
      tenantId: string,
      runId: string,
      format: ExportFormat,
      signal?: AbortSignal,
    ): Promise<ExportResult> {
      const tid = asObjectId(tenantId);
      const rid = asRunId(runId);
      const response = await sendHttp(
        `/api/v1/tenants/${tid}/evaluation-runs/${rid}/export?format=${format}`,
        {
          method: "GET",
          headers: { "X-Tenant-Id": tid },
          signal,
        },
        options,
      );
      const retryAt = parseRetryAt(response.headers.get("retry-after"));
      if (!response.ok) {
        let payload: unknown;
        try {
          payload = await response.json();
        } catch (error) {
          if (isAborted(error, signal)) throw new EvaluationError("Yêu cầu đã bị hủy.", "aborted", response.status);
          throw new EvaluationError(`Không thể xuất dữ liệu (HTTP ${response.status}).`, "http", response.status, undefined, {}, retryAt);
        }
        throw extractError(payload, response.status, retryAt);
      }
      const contentType = response.headers.get("content-type") ?? "";
      const expectedMime = format === "csv" ? "text/csv" : "application/json";
      if (!contentType.toLowerCase().includes(expectedMime)) {
        throw invalid(response.status);
      }
      try {
        const blob = await response.blob();
        if (blob.size === 0) throw invalid(response.status);
        const filename = parseFilename(response.headers.get("content-disposition"), `evaluation-${rid}.${format}`);
        return { blob, filename, contentType };
      } catch (error) {
        if (isAborted(error, signal)) throw new EvaluationError("Yêu cầu đã bị hủy.", "aborted", response.status);
        if (error instanceof EvaluationError) throw error;
        throw invalid(response.status);
      }
    },
  };
}

export const evaluationApi = createEvaluationApi();
