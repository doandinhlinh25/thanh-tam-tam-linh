import { describe, expect, it, vi } from "vitest";
import { courseId, failure, shared, tenantId } from "../../../test/workspaceFixtures";
import { createCourseDeletionApi } from "./courseDeletionApi";

const documentId = "177b0254-960d-4cc3-9471-800223962441";
const deletionId = `del-${"a".repeat(64)}`;
const body = (status = "DELETING", cleanupStatus = "PENDING") => shared({ documentId, deletionId, status, cleanupStatus, deletedAt: "2026-12-22T05:00:00Z" });
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
const setup = (response: Response) => { const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response); return { fetcher, api: createCourseDeletionApi({ fetcher, baseUrl: "" }) }; };

describe("courseDeletionApi", () => {
  it("sends a body-less DELETE with tenant and CSRF and accepts 202", async () => {
    const { fetcher, api } = setup(json(body(), 202));
    await expect(api.remove(tenantId, courseId, documentId, "csrf-1")).resolves.toMatchObject({ status: "DELETING", cleanupStatus: "PENDING", deletionId });
    const [url, init] = fetcher.mock.calls[0];
    expect(new URL(String(url)).pathname).toBe(`/api/v1/courses/${courseId}/documents/${documentId}`);
    expect(init).toMatchObject({ method: "DELETE", headers: { "X-Tenant-Id": tenantId, "X-CSRF-Token": "csrf-1" } });
    expect(init?.body).toBeUndefined();
  });

  it("accepts 200 for a document that was already deleted", async () => {
    await expect(setup(json(body("DELETED", "DONE"))).api.remove(tenantId, courseId, documentId, "c")).resolves.toMatchObject({ status: "DELETED" });
  });

  it("reads progress from /deletion with CSRF", async () => {
    const { fetcher, api } = setup(json(body("DELETED", "DONE")));
    await api.progress(tenantId, courseId, documentId, "csrf-1");
    expect(new URL(String(fetcher.mock.calls[0][0])).pathname).toBe(`/api/v1/courses/${courseId}/documents/${documentId}/deletion`);
    expect(fetcher.mock.calls[0][1]?.headers).toMatchObject({ "X-CSRF-Token": "csrf-1" });
  });

  it("rejects a reply about another document or with an unknown status", async () => {
    await expect(setup(json(shared({ documentId: "other", deletionId, status: "DELETING", cleanupStatus: "PENDING", deletedAt: "2026-12-22T05:00:00Z" }), 202)).api.remove(tenantId, courseId, documentId, "c")).rejects.toMatchObject({ kind: "invalid-response" });
    await expect(setup(json(body("GONE"), 202)).api.remove(tenantId, courseId, documentId, "c")).rejects.toMatchObject({ kind: "invalid-response" });
  });

  it("keeps the service error code and validates IDs before sending", async () => {
    await expect(setup(json(failure("ACCESS_DENIED"), 403)).api.remove(tenantId, courseId, documentId, "c")).rejects.toMatchObject({ status: 403, errorCode: "ACCESS_DENIED" });
    const { fetcher, api } = setup(json(body(), 202));
    await expect(api.remove(tenantId, courseId, "../x", "c")).rejects.toMatchObject({ status: 400 });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
