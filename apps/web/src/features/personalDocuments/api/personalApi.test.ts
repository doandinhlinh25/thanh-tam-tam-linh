import { describe, expect, it, vi } from "vitest";
import { courseId, failure, secondTenantId, shared, tenantId } from "../../../test/workspaceFixtures";
import { deleted, deleting, pdf, pdfBytes, personalPage, personalRoot } from "../../../test/personalFixtures";
import { createPersonalApi } from "./personalApi";

const signal = new AbortController().signal;
const upload = { file: new File([pdfBytes], pdf.fileName, { type: pdf.contentType }), key: "attempt-1" };
const filters = { page: 1, q: "", status: "" } as const;
function client(response: Response) {
  const fetcher = vi.fn().mockResolvedValueOnce(response), denied = vi.fn();
  const api = createPersonalApi(tenantId, { baseUrl: "https://gateway.example.test", fetcher }, denied);
  return { api, fetcher, denied };
}

describe("owner-private gateway requests", () => {
  it("encodes filters and sends the tenant only to the public gateway with credentials", async () => {
    const { api, fetcher } = client(Response.json(shared(personalPage([{ ...pdf, courseId }]))));
    const q = "[RAG] & bài học";
    await api.list({ ...filters, q, courseId, status: "pending" }, signal);
    const [url, init] = fetcher.mock.calls[0];
    expect(url.origin + url.pathname).toBe("https://gateway.example.test" + personalRoot);
    expect(Object.fromEntries(url.searchParams)).toEqual({ page: "1", pageSize: "20", q, courseId, status: "pending" });
    expect(init).toMatchObject({ method: "GET", credentials: "include", cache: "no-store", redirect: "error", headers: { "X-Tenant-Id": tenantId } });
  });
  it("rejects invalid inputs before sending anything", async () => {
    const { api, fetcher } = client(Response.json(null));
    for (const change of [{ q: "q".repeat(101) }, { page: 0 }, { page: 10001 }, { page: 1.5 }, { courseId: "bad" }]) {
      await expect(api.list({ ...filters, ...change }, signal)).rejects.toMatchObject({ kind: "invalid-response" });
    }
    await expect(api.upload({ ...upload, key: "!" }, "csrf", signal)).rejects.toThrow();
    await expect(api.remove(pdf.id, " ", signal)).rejects.toThrow();
    await expect(api.detail("../other", signal)).rejects.toThrow();
    await expect(createPersonalApi("invalid", { fetcher }).list(filters, signal)).rejects.toThrow();
    await expect(api.list(filters, AbortSignal.abort())).rejects.toMatchObject({ kind: "aborted" });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it.each([undefined, courseId])("uploads one multipart file, optional label %s and no owner field", async label => {
    const { api, fetcher } = client(Response.json(shared({ ...pdf, courseId: label ?? null }), { status: 202 }));
    expect((await api.upload({ ...upload, courseId: label }, "csrf", signal)).id).toBe(pdf.id);
    const [url, init] = fetcher.mock.calls[0];
    expect(url.pathname).toBe(personalRoot);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "X-Tenant-Id": tenantId, "X-CSRF-Token": "csrf", "Idempotency-Key": upload.key });
    expect([...init.body.keys()]).toEqual(label ? ["file", "courseId"] : ["file"]);
    expect(init.body.get("file")).toBe(upload.file);
    expect(init.body.get("courseId")).toBe(label ?? null);
  });
  it("rejects misleading upload acknowledgements without replaying the write", async () => {
    for (const response of [Response.json(shared(pdf)), new Response("<html>", { status: 202 }),
      new Response("{", { status: 202, headers: { "Content-Type": "application/json" } }),
      ...[{ tenantId: secondTenantId }, { courseId }, { byteSize: 14 }, { status: "UPLOADING" }]
        .map(change => Response.json(shared({ ...pdf, ...change }), { status: 202 }))]) {
      const { api, fetcher } = client(response);
      await expect(api.upload(upload, "csrf", signal)).rejects.toMatchObject({ kind: "invalid-response" });
      expect(fetcher).toHaveBeenCalledTimes(1);
    }
  });
  it("distinguishes a missing source, forbidden label and lost membership", async () => {
    const missing = client(Response.json(failure("RESOURCE_NOT_FOUND"), { status: 404 }));
    await expect(missing.api.detail(pdf.id, signal)).rejects.toMatchObject({ status: 404 });
    expect(missing.denied).not.toHaveBeenCalled();
    for (const code of ["ACCESS_DENIED", "TENANT_ACCESS_DENIED", "FEATURE_DISABLED", "SESSION_INVALID"]) {
      const status = code === "SESSION_INVALID" ? 401 : 403;
      const { api, denied } = client(Response.json(failure(code), { status }));
      await expect(api.upload({ ...upload, courseId }, "csrf", signal)).rejects.toMatchObject({ status, errorCode: code });
      expect(denied).toHaveBeenCalledTimes(code === "ACCESS_DENIED" ? 0 : 1);
    }
  });
  it.each([401, 403])("honors HTTP %i even when the gateway error envelope is malformed", async status => {
    const { api, denied } = client(Response.json({ successful: false, data: null, error: {} }, { status }));
    await expect(api.list(filters, signal)).rejects.toThrow();
    expect(denied).toHaveBeenCalledWith(expect.objectContaining({ status }));
  });
  it("respects a non-JSON 429 across filters until Retry-After expires", async () => {
    vi.useFakeTimers();
    try {
      const { api, fetcher } = client(new Response("busy", { status: 429, headers: { "Retry-After": "30" } }));
      fetcher.mockResolvedValueOnce(Response.json(shared(personalPage())));
      await expect(api.list(filters, signal)).rejects.toMatchObject({ status: 429, retryAt: Date.now() + 30000 });
      await expect(api.list({ ...filters, q: "x" }, signal)).rejects.toMatchObject({ status: 429 });
      expect(fetcher).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(30000);
      expect((await api.list(filters, signal)).total).toBe(1);
    } finally { vi.useRealTimers(); }
  });
  it("checks original status, MIME, byte count and signature before returning a blob", async () => {
    const content = (body: string, type: string = pdf.contentType) => client(new Response(body, { headers: { "Content-Type": type } })).api.content(pdf, signal);
    expect(await content(pdfBytes)).toMatchObject({ size: pdf.byteSize, type: pdf.contentType });
    for (const [body, type] of [[pdfBytes, "text/html"], ["<invalid>"], [""], [pdfBytes + "x"]]) {
      await expect(content(body, type)).rejects.toMatchObject({ kind: "invalid-response" });
    }
    const { api, fetcher } = client(Response.json(null));
    await expect(api.content({ ...pdf, tenantId: secondTenantId }, signal)).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it.each([[202, deleting], [200, deleted]] as const)("sends a bodyless DELETE and checks HTTP %i", async (status, result) => {
    const { api, fetcher } = client(Response.json(shared(result), { status }));
    expect((await api.remove(pdf.id, "csrf", signal)).pending).toBe(result.cleanupPending);
    const [url, init] = fetcher.mock.calls[0];
    expect(url.pathname).toBe(personalRoot + "/" + pdf.id);
    expect(init).toMatchObject({ method: "DELETE", headers: { "X-Tenant-Id": tenantId, "X-CSRF-Token": "csrf" } });
    expect(init.body).toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
