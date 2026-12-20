import { describe, expect, it, vi } from "vitest";
import {
  buildActivityExportQueryString,
  buildActivityListQueryString,
  createActivityAuditApi,
  decodeActivityEvent,
  decodeActivityList,
  extractSafeExportFilename,
} from "./activityAuditApi";
import { WorkspaceError } from "../../workspace/api/workspaceRequest";

const TENANT_ID = "aaaaaaaaaaaaaaaaaaaaaaaa";
const USER_ID = "bbbbbbbbbbbbbbbbbbbbbbbb";
const COURSE_ID = "cccccccccccccccccccccccc";
const EVENT_ID = "dddddddddddddddddddddddd";

function validEvent(overrides: Record<string, unknown> = {}) {
  return {
    id: EVENT_ID,
    tenantId: TENANT_ID,
    userId: USER_ID,
    action: "course:update",
    version: 2,
    source: "tenant",
    outcome: "committed",
    courseId: COURSE_ID,
    resourceType: "course",
    resourceId: COURSE_ID,
    targetUserId: null,
    createdAt: "2026-12-15T07:30:00.000Z",
    ...overrides,
  };
}

function validListPayload(overrides: Record<string, unknown> = {}) {
  return {
    items: [validEvent()],
    total: 1,
    page: 1,
    pageSize: 20,
    totalPages: 1,
    window: { from: "2026-12-01T00:00:00.000Z", to: "2026-12-16T00:00:00.000Z" },
    coverage: { sources: ["tenant"], includesFailedAttempts: false, legacyCourseAttribution: "unavailable" },
    ...overrides,
  };
}

describe("activityAuditApi", () => {
  it("builds list query with page/pageSize and export query with format only (no page/pageSize)", () => {
    expect(buildActivityListQueryString({ page: 1, pageSize: 20 })).toBe("page=1&pageSize=20");
    expect(
      buildActivityListQueryString({ q: "course", action: "course:update", courseId: COURSE_ID, page: 2, pageSize: 50 }),
    ).toBe(`q=course&courseId=${COURSE_ID}&action=course%3Aupdate&page=2&pageSize=50`);
    expect(buildActivityExportQueryString({ userId: USER_ID, format: "csv" })).toBe(`userId=${USER_ID}&format=csv`);
  });

  it("reads list via reporting envelope with X-Tenant-Id and validates legacy v1 events", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          code: "success",
          data: validListPayload({
            items: [
              validEvent({
                version: 1,
                action: "tenant_write",
                courseId: null,
                resourceType: null,
                resourceId: null,
                targetUserId: null,
              }),
            ],
          }),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const api = createActivityAuditApi({ fetcher: fetchMock, baseUrl: "" });
    const res = await api.list(TENANT_ID, { page: 1, pageSize: 20 });

    const [url, init] = fetchMock.mock.calls[0];
    const target = url instanceof URL ? `${url.pathname}${url.search}` : String(url);
    expect(target).toBe(`/api/v1/tenants/${TENANT_ID}/activity?page=1&pageSize=20`);
    expect(init?.credentials).toBe("include");
    expect(init?.cache).toBe("no-store");
    expect(new Headers(init?.headers).get("X-Tenant-Id")).toBe(TENANT_ID);
    expect(res.items[0].version).toBe(1);
    expect(res.coverage.sources).toEqual(["tenant"]);
  });

  it("reads event detail with zero query params", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ code: "success", data: validEvent() }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const api = createActivityAuditApi({ fetcher: fetchMock, baseUrl: "" });
    const ev = await api.detail(TENANT_ID, EVENT_ID);
    const [url] = fetchMock.mock.calls[0];
    const target = url instanceof URL ? `${url.pathname}${url.search}` : String(url);
    expect(target).toBe(`/api/v1/tenants/${TENANT_ID}/activity/${EVENT_ID}`);
    expect(ev.id).toBe(EVENT_ID);
  });

  it("exports CSV/JSON attachment and surfaces 413 EXPORT_TOO_LARGE via reporting error envelope", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response("\uFEFFid,action\n1,course:update\n", {
          status: 200,
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="activity-${TENANT_ID}.csv"`,
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ code: "error", message: "Quá lớn", reasonCode: "EXPORT_TOO_LARGE" }),
          { status: 413, headers: { "Content-Type": "application/json" } },
        ),
      );

    const api = createActivityAuditApi({ fetcher: fetchMock, baseUrl: "" });
    const file = await api.exportFile(TENANT_ID, { format: "csv" });
    expect(file.filename).toBe(`activity-${TENANT_ID}.csv`);
    expect(file.blob.size).toBeGreaterThan(0);

    await expect(api.exportFile(TENANT_ID, { format: "json" })).rejects.toMatchObject({
      kind: "api",
      status: 413,
      errorCode: "EXPORT_TOO_LARGE",
    });
  });

  it("rejects mismatched export Content-Type (e.g. text/html SPA fallback) and surfaces 401/429/503/abort", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("<html>spa</html>", { status: 200, headers: { "Content-Type": "text/html" } }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: "error", message: "Expired", reasonCode: "SESSION_INVALID" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: "error", message: "Too many", reasonCode: "RATE_LIMITED" }), {
          status: 429,
          headers: { "Content-Type": "application/json", "Retry-After": "15" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: "error", message: "Unavailable", reasonCode: "DEPENDENCY_UNAVAILABLE" }), {
          status: 503,
          headers: { "Content-Type": "application/json" },
        }),
      );

    const api = createActivityAuditApi({ fetcher: fetchMock, baseUrl: "" });
    await expect(api.exportFile(TENANT_ID, { format: "csv" })).rejects.toMatchObject({ kind: "invalid-response" });
    await expect(api.exportFile(TENANT_ID, { format: "csv" })).rejects.toMatchObject({ status: 401, errorCode: "SESSION_INVALID" });
    await expect(api.exportFile(TENANT_ID, { format: "csv" })).rejects.toMatchObject({ status: 429, errorCode: "RATE_LIMITED" });
    await expect(api.exportFile(TENANT_ID, { format: "csv" })).rejects.toMatchObject({ status: 503, errorCode: "DEPENDENCY_UNAVAILABLE" });
  });

  it("rejects unsafe filenames, mismatched tenantId/page, and oversized items", () => {
    expect(extractSafeExportFilename('attachment; filename="../../evil.csv"', TENANT_ID, "csv")).toBe(`activity-${TENANT_ID}.csv`);
    expect(() => decodeActivityEvent(validEvent({ tenantId: "bbbbbbbbbbbbbbbbbbbbbbbb" }), TENANT_ID)).toThrow(WorkspaceError);
    expect(() => decodeActivityList(validListPayload({ page: 2 }), TENANT_ID, 1, 20)).toThrow(WorkspaceError);
    expect(() =>
      decodeActivityList(
        validListPayload({ pageSize: 1, items: [validEvent(), validEvent()] }),
        TENANT_ID,
        1,
        1,
      ),
    ).toThrow(WorkspaceError);
  });
});
