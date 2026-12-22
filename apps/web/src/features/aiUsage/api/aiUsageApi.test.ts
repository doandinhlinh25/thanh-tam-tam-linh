import { describe, expect, it, vi } from "vitest";
import { buildAiUsageQueryString, createAiUsageApi, decodeAiUsageReport } from "./aiUsageApi";
import { WorkspaceError } from "../../workspace/api/workspaceRequest";

const TENANT_ID = "aaaaaaaaaaaaaaaaaaaaaaaa";
const COURSE_ID = "dddddddddddddddddddddddd";

function validPayload(overrides: Record<string, unknown> = {}) {
  return {
    tenantId: TENANT_ID,
    from: "2026-12-14",
    to: "2026-12-21",
    timezone: "UTC",
    groupBy: "day",
    totals: {
      requestCount: 12,
      llmCallCount: 10,
      promptTokens: 1200,
      completionTokens: 450,
      totalTokens: 1650,
      invalidTokenRecordCount: 1,
      modelUnavailableRequests: 2,
    },
    items: [
      {
        day: "2026-12-20",
        courseId: null,
        courseName: null,
        model: null,
        requestCount: 12,
        llmCallCount: 10,
        promptTokens: 1200,
        completionTokens: 450,
        totalTokens: 1650,
        invalidTokenRecordCount: 1,
        modelUnavailableRequests: 2,
      },
    ],
    page: 1,
    pageSize: 20,
    totalGroups: 1,
    totalPages: 1,
    asOf: "2026-12-20T06:00:00Z",
    scopeFingerprint: "fp-1",
    quota: {
      scope: "tenant",
      day: "2026-12-20",
      resetAt: "2026-12-21T00:00:00Z",
      chatRuntime: { enabled: false, limit: null, used: 15, remaining: null, source: "chat.model_usage" },
      tenantReservations: { day: "2026-12-20", limit: 0, consumed: 0, remaining: 0, source: "tenant.daily_usage", asOf: "2026-12-20T06:00:00Z" },
      perCourseOrModelLimits: false,
      historicalLimitSnapshots: false,
    },
    quotaVisibility: "tenant_managers_only",
    coverage: "persisted_course_chat_responses",
    ...overrides,
  };
}

describe("aiUsageApi", () => {
  it("builds exact query params omitting empty optional filters", () => {
    expect(buildAiUsageQueryString({ groupBy: "day", page: 1, pageSize: 20 })).toBe("groupBy=day&page=1&pageSize=20");
    expect(
      buildAiUsageQueryString({
        from: "2026-12-01",
        to: "2026-12-08",
        courseId: COURSE_ID,
        model: "gpt-4o-mini",
        groupBy: "day-course-model",
        page: 2,
        pageSize: 50,
      }),
    ).toBe(`from=2026-12-01&to=2026-12-08&courseId=${COURSE_ID}&model=gpt-4o-mini&groupBy=day-course-model&page=2&pageSize=50`);
  });

  it("sends GET with X-Tenant-Id and credentials include, and decodes owner/admin dual-ledger quota", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ successful: true, data: validPayload(), error: null }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const api = createAiUsageApi({ fetcher: fetchMock, baseUrl: "" });
    const result = await api.report(TENANT_ID, { groupBy: "day", page: 1, pageSize: 20 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    const target = url instanceof URL ? `${url.pathname}${url.search}` : String(url);
    expect(target).toBe(`/api/v1/tenants/${TENANT_ID}/ai-usage?groupBy=day&page=1&pageSize=20`);
    expect(init?.credentials).toBe("include");
    expect(init?.cache).toBe("no-store");
    expect(new Headers(init?.headers).get("X-Tenant-Id")).toBe(TENANT_ID);
    expect(result.quota?.chatRuntime.limit).toBeNull();
    expect(result.quota?.chatRuntime.remaining).toBeNull();
    expect(result.quota?.tenantReservations?.limit).toBe(0);
  });

  it("decodes the Tenant v1 Vietnam-day ledger and rejects an incomplete one", () => {
    const quota = validPayload().quota;
    const ledger = {
      day: "2026-12-21",
      limit: 100,
      consumed: 7,
      remaining: 93,
      source: "tenant.chat_quota_daily",
      timezone: "Asia/Ho_Chi_Minh",
      resetAt: "2026-12-21T17:00:00.000Z",
      asOf: "2026-12-20T18:00:00.000Z",
    };
    const decode = (tenantReservations: unknown) =>
      decodeAiUsageReport(validPayload({ quota: { ...quota, tenantReservations } }), TENANT_ID);

    expect(decode(ledger).quota?.tenantReservations).toEqual(ledger);
    expect(() => decode({ ...ledger, timezone: "UTC" })).toThrow(WorkspaceError);
    expect(() => decode({ ...ledger, resetAt: undefined })).toThrow(WorkspaceError);
    expect(() => decode({ ...ledger, source: "tenant.other" })).toThrow(WorkspaceError);
  });

  it("decodes lecturer report with quota: null", () => {
    const decoded = decodeAiUsageReport(validPayload({ quota: null }), TENANT_ID, "day");
    expect(decoded.quota).toBeNull();
    expect(decoded.totals.totalTokens).toBe(1650);
  });

  it("rejects mismatched tenantId, non-UTC timezone, invalid source, or >100 items", () => {
    expect(() => decodeAiUsageReport(validPayload({ tenantId: "bbbbbbbbbbbbbbbbbbbbbbbb" }), TENANT_ID)).toThrow(WorkspaceError);
    expect(() => decodeAiUsageReport(validPayload({ timezone: "Asia/Ho_Chi_Minh" }), TENANT_ID)).toThrow(WorkspaceError);
    expect(() => decodeAiUsageReport(validPayload({ groupBy: "course" }), TENANT_ID, "day")).toThrow(WorkspaceError);
    expect(() =>
      decodeAiUsageReport(
        validPayload({
          quota: {
            ...validPayload().quota,
            chatRuntime: { enabled: true, limit: 100, used: 10, remaining: 90, source: "wrong.source" },
          },
        }),
        TENANT_ID,
      ),
    ).toThrow(WorkspaceError);
    expect(() =>
      decodeAiUsageReport(
        validPayload({
          items: Array.from({ length: 101 }, () => validPayload().items[0]),
        }),
        TENANT_ID,
      ),
    ).toThrow(WorkspaceError);
    expect(() =>
      decodeAiUsageReport(
        validPayload({
          pageSize: 2,
          items: [validPayload().items[0], validPayload().items[0], validPayload().items[0]],
        }),
        TENANT_ID,
        "day",
        1,
        2,
      ),
    ).toThrow(WorkspaceError);
    expect(() => decodeAiUsageReport(validPayload({ page: 2 }), TENANT_ID, "day", 1, 20)).toThrow(WorkspaceError);
  });

  it("surfaces 409 SCOPE_CHANGED and 403 FEATURE_DISABLED via shared error envelope", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            successful: false,
            data: null,
            error: { errorCode: "SCOPE_CHANGED", errorMessage: "Reporting scope changed", fieldErrors: {} },
          }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            successful: false,
            data: null,
            error: { errorCode: "FEATURE_DISABLED", errorMessage: "Disabled", fieldErrors: {} },
          }),
          { status: 403, headers: { "Content-Type": "application/json" } },
        ),
      );
    const api = createAiUsageApi({ fetcher: fetchMock, baseUrl: "" });
    await expect(api.report(TENANT_ID, { groupBy: "day", page: 1, pageSize: 20 })).rejects.toMatchObject({
      kind: "api",
      status: 409,
      errorCode: "SCOPE_CHANGED",
    });
    await expect(api.report(TENANT_ID, { groupBy: "day", page: 1, pageSize: 20 })).rejects.toMatchObject({
      kind: "api",
      status: 403,
      errorCode: "FEATURE_DISABLED",
    });
  });
});
