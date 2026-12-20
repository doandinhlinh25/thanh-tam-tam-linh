import { describe, expect, it, vi } from "vitest";
import { createDocumentVersionsApi } from "./documentVersionsApi";
import { WorkspaceError } from "../../workspace/api/workspaceRequest";
import {
  acceptedReceiptFixture,
  makePdfFile,
  purgingVersionFixture,
  retainedVersionFixture,
  sharedError,
  sharedSuccess,
  uploadingReceiptFixture,
  validOperationIdFixture,
  versionPageFixture,
  versionScopeFixture,
} from "../../../test/documentVersionsFixtures";

function requestPath(call: unknown[]): string {
  const target = call[0];
  if (target instanceof URL) return `${target.pathname}${target.search}`;
  return String(target);
}

describe("documentVersionsApi", () => {
  it("lists versions with X-Tenant-Id and page/pageSize query params", async () => {
    const fetchMock = vi.fn().mockResolvedValue(sharedSuccess(versionPageFixture, 200));
    const api = createDocumentVersionsApi({ fetcher: fetchMock, baseUrl: "" });

    const page = await api.list(versionScopeFixture, 2, 10);

    expect(page.currentVersion).toBe(3);
    expect(page.items).toHaveLength(3);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(requestPath(fetchMock.mock.calls[0])).toBe(
      `/api/v1/courses/${versionScopeFixture.courseId}/documents/${versionScopeFixture.documentId}/versions?page=2&pageSize=10`,
    );
    expect(init.method).toBe("GET");
    expect(init.credentials).toBe("include");
    expect((init.headers as Record<string, string>)["X-Tenant-Id"]).toBe(versionScopeFixture.tenantId);
  });

  it("fetches single version detail with zero query params and validates version match", async () => {
    const fetchMock = vi.fn().mockResolvedValue(sharedSuccess(retainedVersionFixture, 200));
    const api = createDocumentVersionsApi({ fetcher: fetchMock, baseUrl: "" });

    const detail = await api.detail(versionScopeFixture, 2);
    expect(detail.documentVersion).toBe(2);
    expect(detail.restorable).toBe(true);
    const url = requestPath(fetchMock.mock.calls[0]);
    expect(url).toBe(
      `/api/v1/courses/${versionScopeFixture.courseId}/documents/${versionScopeFixture.documentId}/versions/2`,
    );
    expect(url).not.toContain("?");
  });

  it("rejects detail response when documentVersion does not match requested version", async () => {
    const fetchMock = vi.fn().mockResolvedValue(sharedSuccess(retainedVersionFixture, 200));
    const api = createDocumentVersionsApi({ fetcher: fetchMock, baseUrl: "" });

    await expect(api.detail(versionScopeFixture, 1)).rejects.toMatchObject({ kind: "invalid-response" });
  });

  it("fetches operation receipt and rejects invalid operationId before network", async () => {
    const fetchMock = vi.fn().mockResolvedValue(sharedSuccess(uploadingReceiptFixture, 200));
    const api = createDocumentVersionsApi({ fetcher: fetchMock, baseUrl: "" });

    await expect(api.operation(versionScopeFixture, "bad-op-id")).rejects.toMatchObject({
      kind: "invalid-response",
    });
    expect(fetchMock).not.toHaveBeenCalled();

    const receipt = await api.operation(versionScopeFixture, validOperationIdFixture);
    expect(receipt.state).toBe("UPLOADING");
    expect(requestPath(fetchMock.mock.calls[0])).toBe(
      `/api/v1/courses/${versionScopeFixture.courseId}/documents/${versionScopeFixture.documentId}/versions/operations/${validOperationIdFixture}`,
    );
  });

  it("replaces PDF with exact file + expectedVersion FormData, CSRF, and Idempotency-Key", async () => {
    const fetchMock = vi.fn().mockResolvedValue(sharedSuccess(acceptedReceiptFixture, 202));
    const api = createDocumentVersionsApi({ fetcher: fetchMock, baseUrl: "" });
    const file = makePdfFile("updated.pdf");

    const receipt = await api.replace(
      versionScopeFixture,
      { file, expectedVersion: 3, idempotencyKey: "ver-replace-01" },
      "csrf-token-123",
    );

    expect(receipt.state).toBe("ACCEPTED");
    expect(receipt.acceptedVersion).toBe(4);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(requestPath(fetchMock.mock.calls[0])).toBe(
      `/api/v1/courses/${versionScopeFixture.courseId}/documents/${versionScopeFixture.documentId}/versions`,
    );
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers["X-Tenant-Id"]).toBe(versionScopeFixture.tenantId);
    expect(headers["X-CSRF-Token"]).toBe("csrf-token-123");
    expect(headers["Idempotency-Key"]).toBe("ver-replace-01");
    expect(headers["Content-Type"]).toBeUndefined();
    const form = init.body as FormData;
    expect(Array.from(form.keys()).sort()).toEqual(["expectedVersion", "file"]);
    expect(form.get("expectedVersion")).toBe("3");
    expect(form.get("file")).toBe(file);
  });

  it("restores retained version with JSON expectedVersion, CSRF, and Idempotency-Key", async () => {
    const fetchMock = vi.fn().mockResolvedValue(sharedSuccess(acceptedReceiptFixture, 202));
    const api = createDocumentVersionsApi({ fetcher: fetchMock, baseUrl: "" });

    const receipt = await api.restore(
      versionScopeFixture,
      { version: 2, expectedVersion: 3, idempotencyKey: "ver-restore-01" },
      "csrf-token-456",
    );

    expect(receipt.acceptedVersion).toBe(4);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(requestPath(fetchMock.mock.calls[0])).toBe(
      `/api/v1/courses/${versionScopeFixture.courseId}/documents/${versionScopeFixture.documentId}/versions/2/restore`,
    );
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/json");
    expect(headers["X-CSRF-Token"]).toBe("csrf-token-456");
    expect(headers["Idempotency-Key"]).toBe("ver-restore-01");
    expect(init.body).toBe(JSON.stringify({ expectedVersion: 3 }));
  });

  it("purges retired version with JSON expectedVersion + CSRF and OMITS Idempotency-Key", async () => {
    const fetchMock = vi.fn().mockResolvedValue(sharedSuccess(purgingVersionFixture, 202));
    const api = createDocumentVersionsApi({ fetcher: fetchMock, baseUrl: "" });

    const version = await api.purge(
      versionScopeFixture,
      { version: 2, expectedVersion: 3 },
      "csrf-token-789",
    );

    expect(version.state).toBe("PURGING");
    expect(version.cleanupPending).toBe(true);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(requestPath(fetchMock.mock.calls[0])).toBe(
      `/api/v1/courses/${versionScopeFixture.courseId}/documents/${versionScopeFixture.documentId}/versions/2/purge`,
    );
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/json");
    expect(headers["X-CSRF-Token"]).toBe("csrf-token-789");
    expect(headers["Idempotency-Key"]).toBeUndefined();
    expect(init.body).toBe(JSON.stringify({ expectedVersion: 3 }));
  });

  it("rejects non-JSON 200 HTML fallback responses", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("<!doctype html><html></html>", {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      }),
    );
    const api = createDocumentVersionsApi({ fetcher: fetchMock, baseUrl: "" });

    await expect(api.list(versionScopeFixture)).rejects.toMatchObject({ kind: "invalid-response" });
  });

  it("propagates shared error envelope codes and enforces 429 Retry-After cooldown", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(sharedError(409, "VERSION_CONFLICT", "Cần đúng expectedVersion hiện tại"))
      .mockResolvedValueOnce(sharedError(429, "RATE_LIMITED", "Quá nhiều yêu cầu", {}, { "Retry-After": "15" }));
    const api = createDocumentVersionsApi({ fetcher: fetchMock, baseUrl: "" });

    await expect(
      api.restore(versionScopeFixture, { version: 2, expectedVersion: 1, idempotencyKey: "k1" }, "csrf"),
    ).rejects.toMatchObject({
      kind: "api",
      status: 409,
      errorCode: "VERSION_CONFLICT",
    });

    await expect(api.list(versionScopeFixture)).rejects.toBeInstanceOf(WorkspaceError);
    // Subsequent call within Retry-After window fails locally without hitting fetch again.
    await expect(api.list(versionScopeFixture)).rejects.toMatchObject({ status: 429 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("enforces expectedVersion upper bounds (2147483646 for replace, 2147483647 for restore/purge)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(sharedSuccess(acceptedReceiptFixture, 202))
      .mockResolvedValueOnce(sharedSuccess(purgingVersionFixture, 202));
    const api = createDocumentVersionsApi({ fetcher: fetchMock, baseUrl: "" });

    await expect(
      api.replace(
        versionScopeFixture,
        { file: makePdfFile(), expectedVersion: 2147483647, idempotencyKey: "k-max" },
        "csrf",
      ),
    ).rejects.toMatchObject({ kind: "invalid-response" });
    expect(fetchMock).not.toHaveBeenCalled();

    await expect(
      api.restore(versionScopeFixture, { version: 2, expectedVersion: 2147483647, idempotencyKey: "k-res" }, "csrf"),
    ).resolves.toMatchObject({ state: "ACCEPTED" });
    await expect(
      api.purge(versionScopeFixture, { version: 2, expectedVersion: 2147483647 }, "csrf"),
    ).resolves.toMatchObject({ state: "PURGING" });
  });

  it("scopes 429 Retry-After deadlines by tenantId and rejects mismatched state/current invariant", async () => {
    const otherTenantScope = { ...versionScopeFixture, tenantId: "507f1f77bcf86cd799439099" };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(sharedError(429, "RATE_LIMITED", "Quá nhiều yêu cầu", {}, { "Retry-After": "30" }))
      .mockResolvedValueOnce(sharedSuccess(versionPageFixture, 200))
      .mockResolvedValueOnce(
        sharedSuccess({ ...retainedVersionFixture, state: "CURRENT", current: false }, 200),
      );
    const api = createDocumentVersionsApi({ fetcher: fetchMock, baseUrl: "" });

    await expect(api.list(versionScopeFixture)).rejects.toMatchObject({ status: 429 });
    // Tenant A is cooled down locally, but Tenant B is unaffected.
    const pageB = await api.list(otherTenantScope);
    expect(pageB.currentVersion).toBe(3);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await expect(api.detail(otherTenantScope, 2)).rejects.toMatchObject({ kind: "invalid-response" });
  });
});
