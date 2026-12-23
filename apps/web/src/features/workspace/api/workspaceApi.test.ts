import { describe, expect, it, vi } from "vitest";
import { createWorkspaceApi, WorkspaceError } from "./workspaceApi";
import { completed, courseId, coursePage, dashboard, document, failedRetryableProcessing, failure, pageOf, processing, reprocessAttempt, secondTenantId, shared, storageUsage, storageUsageEmpty, storageUsageLarge3Gb, storageUsageOverQuota, tenantId, tenantPage, uploadedCourseDocument } from "../../../test/workspaceFixtures";

const scope = { userId: "test-user", tenantId };
const filters = { q: "", status: "" as const, page: 1, pageSize: 20 };
const client = (body: unknown, status = 200, headers: HeadersInit = {}) => {
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status, headers }));
  return { api: createWorkspaceApi({ baseUrl: "https://gateway.example.test", fetcher }), fetcher };
};

describe("workspace contract adapters", () => {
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
  it("leaves deleted course documents out of the dashboard's recent list", async () => {
    const deleted = { ...dashboard.documents.values!.recentDocuments[0], id: "deleted-doc", fileName: null, rawStatus: "DELETED" };
    const input = { ...dashboard, documents: { available: true, values: { total: 2, byStatus: { pending: 2, processing: 0, completed: 0, failed: 0 }, recentDocuments: [deleted, ...dashboard.documents.values!.recentDocuments] } } };
    const result = await client({ code: "success", data: input }).api.dashboard(scope);
    expect(result.documents.available && result.documents.values.recentDocuments.map(item => item.id)).toEqual(dashboard.documents.values!.recentDocuments.map(item => item.id));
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
  it("reads tenant storage quota with exact X-Tenant-Id, no query params, and no-store", async () => {
    const { api, fetcher } = client(shared(storageUsage));
    const result = await api.storageUsage(tenantId);
    const [url, init] = fetcher.mock.calls[0];
    expect(url.origin).toBe("https://gateway.example.test");
    expect(url.pathname).toBe(`/api/v1/tenants/${tenantId}/storage`);
    expect(url.search).toBe("");
    expect(init).toMatchObject({ credentials: "include", redirect: "error", cache: "no-store", headers: { "X-Tenant-Id": tenantId } });
    expect(result).toEqual(storageUsage);
  });
  it("accepts empty, over-quota, and >2GiB tenant storage usage snapshots", async () => {
    expect(await client(shared(storageUsageEmpty)).api.storageUsage(tenantId)).toEqual(storageUsageEmpty);
    expect(await client(shared(storageUsageOverQuota)).api.storageUsage(tenantId)).toEqual(storageUsageOverQuota);
    expect(await client(shared(storageUsageLarge3Gb)).api.storageUsage(tenantId)).toEqual(storageUsageLarge3Gb);
  });
  it.each([
    ["wrong tenant", { ...storageUsage, tenantId: secondTenantId }],
    ["zero limit", { ...storageUsage, limitBytes: 0, remainingBytes: 0, overQuota: true }],
    ["negative used", { ...storageUsage, usedBytes: -1 }],
    ["bad scope", { ...storageUsage, accountingScope: "bucket_total" }],
    ["allocated mismatch", { ...storageUsage, allocatedBytes: storageUsage.usedBytes }],
    ["remaining mismatch", { ...storageUsage, remainingBytes: 0 }],
    ["overQuota mismatch", { ...storageUsage, overQuota: true }],
    ["bad asOf", { ...storageUsage, asOf: "not-a-date" }],
  ])("rejects invalid storageUsage payload: %s", async (_label, payload) => {
    await expect(client(shared(payload)).api.storageUsage(tenantId)).rejects.toMatchObject({ kind: "invalid-response" });
  });
  it("rejects invalid tenantId before transport on storageUsage", async () => {
    const { api, fetcher } = client(shared(storageUsage));
    await expect(api.storageUsage("not-a-hex-id")).rejects.toMatchObject({ kind: "invalid-response" });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it.each([
    [401, "SESSION_INVALID"],
    [403, "ACCESS_DENIED"],
    [403, "FEATURE_DISABLED"],
    [503, "STORAGE_ACCOUNT_NOT_READY"],
    [503, "STORAGE_ACCOUNT_UNAVAILABLE"],
    [503, "STORAGE_POLICY_UNAVAILABLE"],
  ])("preserves structured storageUsage error %d %s", async (status, errorCode) => {
    await expect(client(failure(errorCode), status).api.storageUsage(tenantId)).rejects.toMatchObject({ kind: "api", status, errorCode });
  });
  it("decodes processing.reprocess eligibility and rejects invalid reprocess reason codes", async () => {
    const enabled = await client(shared(failedRetryableProcessing)).api.processing(scope, document);
    expect(enabled.reprocess).toEqual({ enabled: true, stateEligible: true, reasonCode: null });
    const disabled = await client(shared(processing)).api.processing(scope, document);
    expect(disabled.reprocess).toEqual({ enabled: false, stateEligible: false, reasonCode: "FEATURE_DISABLED" });
    await expect(client(shared({ ...processing, reprocess: { enabled: true, stateEligible: false, reasonCode: "UNKNOWN" } })).api.processing(scope, document))
      .rejects.toMatchObject({ kind: "invalid-response" });
  });
  it("uploads course PDF with CSRF and Idempotency-Key, omits X-Tenant-Id, and requires 202", async () => {
    const { api, fetcher } = client(shared(uploadedCourseDocument), 202);
    const file = new File(["%PDF-1.4\nhello"], "Bài giảng 02.pdf", { type: "application/pdf" });
    const result = await api.uploadCourseDocument(scope, courseId, file, "csrf-token", "idem-key-1");
    expect(result).toEqual(uploadedCourseDocument);
    const [url, init] = fetcher.mock.calls[0];
    expect(url.pathname).toBe(`/api/v1/courses/${courseId}/documents`);
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("include");
    expect(init.headers).toEqual({ "X-CSRF-Token": "csrf-token", "Idempotency-Key": "idem-key-1" });
    expect(init.body).toBeInstanceOf(FormData);
    expect((init.body as FormData).get("file")).toBe(file);
    await expect(client(shared(uploadedCourseDocument), 200).api.uploadCourseDocument(scope, courseId, file, "csrf-token", "idem-key-1"))
      .rejects.toMatchObject({ kind: "invalid-response" });
    await expect(client(shared({ ...uploadedCourseDocument, tenantId: secondTenantId }), 202).api.uploadCourseDocument(scope, courseId, file, "csrf-token", "idem-key-1"))
      .rejects.toMatchObject({ kind: "invalid-response" });
  });
  it("maps Kong non-envelope upload errors and Document Service errors cleanly", async () => {
    const file = new File(["%PDF-1.4"], "doc.pdf", { type: "application/pdf" });
    await expect(client({ message: "Invalid session." }, 401).api.uploadCourseDocument(scope, courseId, file, "csrf", "key-1"))
      .rejects.toMatchObject({ kind: "api", status: 401, errorCode: "SESSION_INVALID" });
    await expect(client({ message: "Origin is not allowed." }, 403).api.uploadCourseDocument(scope, courseId, file, "csrf", "key-1"))
      .rejects.toMatchObject({ kind: "api", status: 403, errorCode: "ORIGIN_NOT_ALLOWED" });
    await expect(client({ message: "CSRF proof required." }, 403).api.uploadCourseDocument(scope, courseId, file, "csrf", "key-1"))
      .rejects.toMatchObject({ kind: "api", status: 403, errorCode: "CSRF_REQUIRED" });
    await expect(client({ message: "Access denied." }, 403).api.uploadCourseDocument(scope, courseId, file, "csrf", "key-1"))
      .rejects.toMatchObject({ kind: "api", status: 403, errorCode: "ACCESS_DENIED" });
    await expect(client({ message: "Authorization service unavailable." }, 503).api.uploadCourseDocument(scope, courseId, file, "csrf", "key-1"))
      .rejects.toMatchObject({ kind: "api", status: 503, errorCode: "DEPENDENCY_UNAVAILABLE" });
    await expect(client(failure("DOCUMENT_FILE_TOO_LARGE"), 413).api.uploadCourseDocument(scope, courseId, file, "csrf", "key-1"))
      .rejects.toMatchObject({ kind: "api", status: 413, errorCode: "DOCUMENT_FILE_TOO_LARGE" });
    await expect(client(failure("DOCUMENT_IDEMPOTENCY_CONFLICT"), 409).api.uploadCourseDocument(scope, courseId, file, "csrf", "key-1"))
      .rejects.toMatchObject({ kind: "api", status: 409, errorCode: "DOCUMENT_IDEMPOTENCY_CONFLICT" });
  });
  it("reprocesses failed documents with X-Tenant-Id, CSRF, Idempotency-Key, empty JSON body and 202", async () => {
    const { api, fetcher } = client(shared(reprocessAttempt), 202);
    const result = await api.reprocessDocument(scope, document, "csrf-2", "reprocess:key_1");
    expect(result).toEqual(reprocessAttempt);
    const [url, init] = fetcher.mock.calls[0];
    expect(url.pathname).toBe(`/api/v1/courses/${courseId}/documents/${document.id}/reprocess`);
    expect(init.method).toBe("POST");
    expect(init.body).toBe("{}");
    expect(init.headers).toEqual({
      "X-Tenant-Id": tenantId,
      "X-CSRF-Token": "csrf-2",
      "Idempotency-Key": "reprocess:key_1",
      "Content-Type": "application/json",
    });
    await expect(api.reprocessDocument(scope, document, "csrf-2", "invalid key with spaces"))
      .rejects.toMatchObject({ kind: "invalid-response" });
    await expect(client(failure("RETRY_RATE_LIMITED"), 429, { "Retry-After": "120" }).api.reprocessDocument(scope, document, "csrf-2", "key-2"))
      .rejects.toSatisfy((error: WorkspaceError) => error.status === 429 && error.errorCode === "RETRY_RATE_LIMITED" && error.retryAt! > Date.now() + 110_000);
  });
});
