import { describe, expect, it, vi } from "vitest";
import { createWorkspaceApi, WorkspaceError } from "./workspaceApi";
import { workspaceRequest } from "./workspaceRequest";
import { completed, courseId, coursePage, dashboard, document, failure, pageOf, processing, secondTenantId, shared, tenantId, tenantPage } from "../../../test/workspaceFixtures";

const scope = { userId: "test-user", tenantId };
const filters = { q: "", status: "" as const, page: 1, pageSize: 20 };
const client = (body: unknown, status = 200, headers: HeadersInit = {}) => {
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status, headers }));
  return { api: createWorkspaceApi({ baseUrl: "https://gateway.example.test", fetcher }), fetcher };
};

describe("workspace contract adapters", () => {
  it("requires both tenant and CSRF before a workspace write", async () => {
    const fetcher = vi.fn();
    for (const [tenant, csrf] of [[tenantId, " "], ["", "test-csrf"]]) {
      await expect(workspaceRequest({ fetcher }, "/api/v1/messages/m/feedback", "shared", undefined, tenant, { csrf, body: {} }))
        .rejects.toBeInstanceOf(WorkspaceError);
    }
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("uses cookie/no-store gateway requests, exact query encoding and selected tenant header", async () => {
    const { api, fetcher } = client(shared(pageOf()));
    await api.documents({ ...scope, courseId }, { ...filters, q: "[RAG] & chương 1", status: "pending" });
    const [url, init] = fetcher.mock.calls[0];
    expect(url.origin).toBe("https://gateway.example.test");
    expect(url.pathname).toBe(`/api/v1/tenants/${tenantId}/documents`);
    expect(Object.fromEntries(url.searchParams)).toEqual({ page: "1", pageSize: "20", q: "[RAG] & chương 1", status: "pending", courseId });
    expect(init).toMatchObject({ credentials: "include", redirect: "error", cache: "no-store", headers: { "X-Tenant-Id": tenantId } });
  });
  it("decodes paged authorized scope metadata without inventing metrics", async () => {
    expect((await client(shared(tenantPage())).api.tenants(1)).tenants[0].role).toBe("tenant_admin");
    expect((await client(shared(coursePage())).api.courses(tenantId, 1)).courses[0]).toEqual({ id: courseId, tenantId, code: "CS01", name: "Nhập môn" });
  });
  it("preserves partial dashboard sections and unknown document values", async () => {
    expect(await client({ code: "success", data: dashboard }).api.dashboard(scope)).toEqual(dashboard);
    expect((await client(shared(pageOf())).api.documents(scope, filters)).items[0]).toEqual(document);
    expect((await client(shared(processing)).api.processing(scope, document)).progress).toBeNull();
    expect((await client(shared(completed)).api.detail(scope, document)).chunkCount).toBe(0);
  });
  it.each([
    ["wrong tenant", { ...document, tenantId: secondTenantId }],
    ["missing null artifact", { ...document, pageCount: undefined }],
    ["invented status", { ...document, uiStatus: "ready" }],
    ["bad timestamp", { ...document, createdAt: "tomorrow" }],
    ["missing excerpt", { ...document, excerptAvailable: true }],
  ])("rejects %s", async (_label, item) => {
    await expect(client(shared(pageOf([item as typeof document]))).api.documents(scope, filters)).rejects.toMatchObject({ kind: "invalid-response" });
  });
  it("rejects other course/document details and inconsistent pagination/counts", async () => {
    await expect(client(shared(document)).api.detail(scope, { id: "other", courseId })).rejects.toBeInstanceOf(WorkspaceError);
    await expect(client(shared(document)).api.detail({ ...scope, courseId: secondTenantId }, document)).rejects.toBeInstanceOf(WorkspaceError);
    await expect(client(shared({ ...pageOf(), totalPages: 10 })).api.documents(scope, filters)).rejects.toBeInstanceOf(WorkspaceError);
    await expect(client({ code: "success", data: { ...dashboard, partial: false } }).api.dashboard(scope)).rejects.toBeInstanceOf(WorkspaceError);
  });
  it("keeps dashboard and Document envelopes separate", async () => {
    await expect(client(shared(dashboard)).api.dashboard(scope)).rejects.toMatchObject({ kind: "invalid-response" });
    await expect(client({ code: "success", data: pageOf() }).api.documents(scope, filters)).rejects.toMatchObject({ kind: "invalid-response" });
  });
  it.each([401, 403, 404, 429, 503, 504])("keeps structured errors at HTTP %d", async status => {
    await expect(client(failure("DEPENDENCY_UNAVAILABLE"), status).api.documents(scope, filters)).rejects.toMatchObject({ kind: "api", status, errorCode: "DEPENDENCY_UNAVAILABLE" });
    await expect(client({ code: "error", message: "internal detail", reasonCode: "FEATURE_DISABLED" }, status).api.dashboard(scope)).rejects.toMatchObject({ kind: "api", status, errorCode: "FEATURE_DISABLED" });
  });
  it("honors Retry-After and does not forward raw server messages", async () => {
    await expect(client(failure("RETRY_RATE_LIMITED"), 429, { "Retry-After": "30" }).api.documents(scope, filters)).rejects.toSatisfy((error: WorkspaceError) => error.retryAt! > Date.now() + 29_000 && !error.message.includes("Synthetic"));
  });
  it("keeps HTTP 429 and its deadline when the error payload cannot be trusted", async () => {
    const partial = { errorCode: "FEATURE_DISABLED", errorMessage: "Synthetic upstream" };
    for (const body of [
      { successful: false, data: null, error: partial },
      { successful: false, data: null, error: { ...partial, fieldErrors: { comment: 42 } } },
      { message: "Slow down" },
    ]) {
      const { api } = client(body, 429, { "Retry-After": "30" });
      const result = api.documents(scope, filters);
      await expect(result).rejects.toMatchObject({ kind: "http", status: 429, errorCode: undefined, fieldErrors: {} });
      await expect(result).rejects.toSatisfy((error: WorkspaceError) => error.retryAt! > Date.now() + 29_000);
    }
  });
  it("preserves cancellation instead of reporting a network failure", async () => {
    const controller = new AbortController(); controller.abort();
    const { api, fetcher } = client(shared(pageOf()));
    await expect(api.documents(scope, filters, controller.signal)).rejects.toMatchObject({ kind: "aborted" });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("rejects unsafe document selectors before transport", async () => {
    const { api, fetcher } = client(shared(document));
    await expect(api.detail(scope, { id: "..", courseId })).rejects.toMatchObject({ kind: "invalid-response" });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("accepts populated attempt/dispatch and nullable stage without inventing artifacts", async () => {
    const input = { ...processing, attempt: { attemptId: "attempt-1", status: "PROCESSING", stage: null, leaseExpired: true }, dispatch: { status: "PENDING", failures: 1, nextRetryAt: null, sentAt: null, error: { reasonCode: "DISPATCH_DELAYED", message: "Đang chờ gửi lại" } } };
    const result = await client(shared(input)).api.processing(scope, document);
    expect(result.attempt).toEqual(input.attempt);
    expect(result.dispatch?.error?.reasonCode).toBe("DISPATCH_DELAYED");
    expect(result.progress).toBeNull();
  });
  it("preserves unavailable documents and available feedback without zero substitution", async () => {
    const input = { ...dashboard, documents: { available: false, values: null }, feedback: { available: true, values: { total: 4, positive: 3, negative: 1, positiveRate: .75 } } };
    expect(await client({ code: "success", data: input }).api.dashboard(scope)).toEqual(input);
  });
  it("accepts zero results and preserves total on an out-of-range page", async () => {
    expect(await client(shared(pageOf([]))).api.documents(scope, filters)).toEqual(pageOf([]));
    const input = pageOf([], 2, 1);
    expect(await client(shared(input)).api.documents(scope, { ...filters, page: 2 })).toEqual(input);
  });
  it("rejects oversized search and invalid page bounds before making requests", async () => {
    const { api, fetcher } = client(shared(pageOf()));
    for (const values of [{ q: "x".repeat(101) }, { page: 0 }, { page: 10001 }, { pageSize: 101 }]) {
      await expect(api.documents(scope, { ...filters, ...values })).rejects.toMatchObject({ kind: "invalid-response" });
    }
    expect(fetcher).not.toHaveBeenCalled();
  });
});
