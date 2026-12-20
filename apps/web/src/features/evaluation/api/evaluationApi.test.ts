import { describe, expect, it, vi } from "vitest";
import { createEvaluationApi, EvaluationError } from "./evaluationApi";
import {
  EVAL_COURSE_ID,
  EVAL_Q1_ID,
  EVAL_RUN_ID,
  EVAL_SET_ID,
  EVAL_TENANT_ID,
  makeCompletedRunView,
  makeRunPage,
  makeRunView,
  makeSetPage,
  makeSetView,
} from "../../../test/evaluationFixtures";

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

describe("evaluationApi", () => {
  it("lists sets with X-Tenant-Id and query params", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({ successful: true, error: null, data: makeSetPage() }),
    );
    const api = createEvaluationApi({ fetcher });
    const page = await api.listSets(EVAL_TENANT_ID, {
      page: 1,
      pageSize: 20,
      courseId: EVAL_COURSE_ID,
      q: "Giải tích",
    });

    expect(page.items).toHaveLength(1);
    const [url, init] = fetcher.mock.calls[0];
    expect(String(url)).toContain(`/api/v1/tenants/${EVAL_TENANT_ID}/evaluation-sets?`);
    expect(String(url)).toContain(`courseId=${EVAL_COURSE_ID}`);
    expect(String(url)).toContain("q=Gi%E1%BA%A3i+t%C3%ADch");
    expect(new Headers(init?.headers).get("X-Tenant-Id")).toBe(EVAL_TENANT_ID);
    expect(init?.credentials).toBe("include");
  });

  it("creates, reads, updates, and soft-deletes (204) a set with CSRF and Idempotency-Key", async () => {
    const setView = makeSetView();
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ successful: true, error: null, data: setView }, 201))
      .mockResolvedValueOnce(jsonResponse({ successful: true, error: null, data: setView }, 200))
      .mockResolvedValueOnce(
        jsonResponse({ successful: true, error: null, data: { ...setView, revision: 2, name: "Đã cập nhật" } }, 200),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const api = createEvaluationApi({ fetcher });

    const created = await api.createSet(
      EVAL_TENANT_ID,
      { name: setView.name, courseId: EVAL_COURSE_ID, questions: setView.questions },
      "csrf-token-1",
      "create-set-12345678",
    );
    expect(created.id).toBe(EVAL_SET_ID);
    const createHeaders = new Headers(fetcher.mock.calls[0][1]?.headers);
    expect(createHeaders.get("X-CSRF-Token")).toBe("csrf-token-1");
    expect(createHeaders.get("Idempotency-Key")).toBe("create-set-12345678");
    expect(createHeaders.get("X-Tenant-Id")).toBe(EVAL_TENANT_ID);

    const fetched = await api.getSet(EVAL_TENANT_ID, EVAL_SET_ID);
    expect(fetched.questions[0].id).toBe(EVAL_Q1_ID);

    const updated = await api.updateSet(
      EVAL_TENANT_ID,
      EVAL_SET_ID,
      { revision: 1, name: "Đã cập nhật", questions: setView.questions },
      "csrf-token-1",
    );
    expect(updated.revision).toBe(2);

    await expect(api.deleteSet(EVAL_TENANT_ID, EVAL_SET_ID, 2, "csrf-token-1")).resolves.toBeUndefined();
    expect(String(fetcher.mock.calls[3][0])).toContain(`/evaluation-sets/${EVAL_SET_ID}?revision=2`);
    expect(fetcher.mock.calls[3][1]?.method).toBe("DELETE");
  });

  it("starts (202), lists, reads, advances, and cancels a run", async () => {
    const queued = makeRunView();
    const completed = makeCompletedRunView();
    const cancelled = makeRunView({ status: "cancelled" });
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ successful: true, error: null, data: queued }, 202))
      .mockResolvedValueOnce(jsonResponse({ successful: true, error: null, data: makeRunPage() }, 200))
      .mockResolvedValueOnce(jsonResponse({ successful: true, error: null, data: queued }, 200))
      .mockResolvedValueOnce(jsonResponse({ successful: true, error: null, data: completed }, 200))
      .mockResolvedValueOnce(jsonResponse({ successful: true, error: null, data: cancelled }, 200));
    const api = createEvaluationApi({ fetcher });

    const started = await api.startRun(EVAL_TENANT_ID, EVAL_SET_ID, 1, "csrf-1", "start-run-12345678");
    expect(started.status).toBe("queued");
    expect(started.nextIndex).toBe(0);

    const history = await api.listRuns(EVAL_TENANT_ID, { page: 1, pageSize: 6, setId: EVAL_SET_ID });
    expect(history.items).toHaveLength(1);

    const detail = await api.getRun(EVAL_TENANT_ID, EVAL_RUN_ID);
    expect(detail.cases).toHaveLength(2);

    const advanced = await api.advanceRun(EVAL_TENANT_ID, EVAL_RUN_ID, 0, "csrf-1");
    expect(advanced.status).toBe("completed");
    expect(advanced.summary.values.answerQuality).toBe(85.5);
    expect(advanced.cases[1].metrics?.values.recall).toBeNull();

    const stopped = await api.cancelRun(EVAL_TENANT_ID, EVAL_RUN_ID, "csrf-1");
    expect(stopped.status).toBe("cancelled");
  });

  it("exports CSV and JSON with Content-Disposition filename and rejects non-2xx JSON failures", async () => {
    const csvText = "\uFEFF\"questionId\",\"question\"\r\n\"evq-1\",\"Test\"";
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(csvText, {
          status: 200,
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="evaluation-${EVAL_RUN_ID}.csv"`,
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(makeCompletedRunView()), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            successful: false,
            data: null,
            error: { errorCode: "ACCESS_DENIED", errorMessage: "Denied", fieldErrors: {} },
          },
          403,
        ),
      );
    const api = createEvaluationApi({ fetcher });

    const csv = await api.exportRun(EVAL_TENANT_ID, EVAL_RUN_ID, "csv");
    expect(csv.filename).toBe(`evaluation-${EVAL_RUN_ID}.csv`);
    expect(csv.blob.size).toBeGreaterThan(0);

    const json = await api.exportRun(EVAL_TENANT_ID, EVAL_RUN_ID, "json");
    expect(json.filename).toBe(`evaluation-${EVAL_RUN_ID}.json`);

    await expect(api.exportRun(EVAL_TENANT_ID, EVAL_RUN_ID, "csv")).rejects.toMatchObject({
      kind: "api",
      status: 403,
      errorCode: "ACCESS_DENIED",
    });
  });

  it("parses Retry-After on 429 EVALUATION_CASE_BUDGET_EXCEEDED and rejects mismatched tenantId", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            successful: false,
            data: null,
            error: {
              errorCode: "EVALUATION_CASE_BUDGET_EXCEEDED",
              errorMessage: "Budget exceeded",
              fieldErrors: {},
            },
          },
          429,
          { "Retry-After": "60" },
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          successful: true,
          error: null,
          data: makeSetView({ tenantId: "507f1f77bcf86cd799439099" }),
        }),
      );
    const api = createEvaluationApi({ fetcher });

    try {
      await api.advanceRun(EVAL_TENANT_ID, EVAL_RUN_ID, 0, "csrf-1");
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(EvaluationError);
      const evalErr = err as EvaluationError;
      expect(evalErr.status).toBe(429);
      expect(evalErr.errorCode).toBe("EVALUATION_CASE_BUDGET_EXCEEDED");
      expect(evalErr.retryAt).toBeGreaterThan(Date.now());
    }

    await expect(api.getSet(EVAL_TENANT_ID, EVAL_SET_ID)).rejects.toMatchObject({
      kind: "invalid-response",
    });
  });
});
