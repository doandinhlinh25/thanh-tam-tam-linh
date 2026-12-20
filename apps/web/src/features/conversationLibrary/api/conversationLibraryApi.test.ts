import { describe, expect, it, vi } from "vitest";
import { WorkspaceError } from "../../workspace/api/workspaceRequest";
import { courseId, shared, tenantId } from "../../../test/workspaceFixtures";
import {
  conversationActive,
  conversationListPage,
  conversationNoCourse,
  conversationPinned,
  sampleExportJson,
  sampleExportTxt,
} from "../../../test/conversationLibraryFixtures";
import { createConversationLibraryApi } from "./conversationLibraryApi";

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

describe("conversationLibraryApi", () => {
  it("lists conversations with only non-empty valid query params and decodes response", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(shared(conversationListPage([conversationPinned, conversationNoCourse], "cursor-2"))),
    );
    const api = createConversationLibraryApi({ fetcher, baseUrl: "" });

    const page = await api.list(tenantId, {
      q: "  triết học  ",
      courseId,
      archived: "all",
      pinned: "true",
      limit: 20,
      cursor: "cursor-1",
    });

    expect(page.items).toHaveLength(2);
    expect(page.items[1].courseId).toBeNull();
    expect(page.nextCursor).toBe("cursor-2");
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0];
    const parsed = new URL(String(url));
    expect(parsed.pathname).toBe("/api/v1/conversation-library");
    expect(parsed.searchParams.get("q")).toBe("triết học");
    expect(parsed.searchParams.get("courseId")).toBe(courseId);
    expect(parsed.searchParams.get("archived")).toBe("all");
    expect(parsed.searchParams.get("pinned")).toBe("true");
    expect(parsed.searchParams.get("limit")).toBe("20");
    expect(parsed.searchParams.get("cursor")).toBe("cursor-1");
    expect((init?.headers as Record<string, string>)["X-Tenant-Id"]).toBe(tenantId);
  });

  it("omits empty q and courseId parameters so backend never receives empty/invalid filters", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(shared(conversationListPage([], "cursor-next-after-empty"))),
    );
    const api = createConversationLibraryApi({ fetcher, baseUrl: "" });

    const page = await api.list(tenantId, { q: "   ", courseId: "", archived: "active" });
    expect(page.items).toEqual([]);
    expect(page.nextCursor).toBe("cursor-next-after-empty");
    const [url] = fetcher.mock.calls[0];
    const parsed = new URL(String(url));
    expect(parsed.searchParams.has("q")).toBe(false);
    expect(parsed.searchParams.has("courseId")).toBe(false);
    expect(parsed.searchParams.get("archived")).toBe("active");
  });

  it("fetches conversation detail and rejects malformed order/metadata", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(shared(conversationActive)))
      .mockResolvedValueOnce(jsonResponse(shared({ items: [], nextCursor: null, order: "wrong_order" })));
    const api = createConversationLibraryApi({ fetcher, baseUrl: "" });

    const detail = await api.detail(tenantId, conversationActive.conversationId);
    expect(detail.conversationId).toBe(conversationActive.conversationId);

    await expect(api.list(tenantId)).rejects.toThrow(WorkspaceError);
  });

  it("sends PATCH with X-CSRF-Token, X-Tenant-Id, and strict compare-and-set revision payload", async () => {
    const updated = { ...conversationActive, title: "Tiêu đề đã sửa", revision: 2 };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(shared(updated)));
    const api = createConversationLibraryApi({ fetcher, baseUrl: "" });

    const result = await api.patch(
      tenantId,
      conversationActive.conversationId,
      { revision: 1, title: "  Tiêu đề đã sửa  " },
      "csrf-token-123",
    );

    expect(result).toEqual(updated);
    const [url, init] = fetcher.mock.calls[0];
    expect(new URL(String(url)).pathname).toBe(`/api/v1/conversation-library/${conversationActive.conversationId}`);
    expect(init?.method).toBe("PATCH");
    expect((init?.headers as Record<string, string>)["X-CSRF-Token"]).toBe("csrf-token-123");
    expect((init?.headers as Record<string, string>)["X-Tenant-Id"]).toBe(tenantId);
    expect(JSON.parse(String(init?.body))).toEqual({ revision: 1, title: "Tiêu đề đã sửa" });
  });

  it("exports raw JSON and TXT attachments as Blobs with sanitized filenames", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(sampleExportJson, {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Content-Disposition": 'attachment; filename="conversation-conv-pinned-01.json"',
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response(sampleExportTxt, {
          status: 200,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Content-Disposition": 'attachment; filename="conversation-conv-pinned-01.txt"',
          },
        }),
      );
    const api = createConversationLibraryApi({ fetcher, baseUrl: "" });

    const jsonRes = await api.exportConversation(tenantId, conversationPinned.conversationId, "json");
    expect(jsonRes.filename).toBe("conversation-conv-pinned-01.json");
    expect(jsonRes.blob.size).toBeGreaterThan(0);

    const txtRes = await api.exportConversation(tenantId, conversationPinned.conversationId, "txt");
    expect(txtRes.filename).toBe("conversation-conv-pinned-01.txt");
    expect(txtRes.blob.size).toBeGreaterThan(0);
  });

  it("decodes 413 EXPORT_TOO_LARGE and 409 CONFLICT shared error envelopes on export", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            successful: false,
            data: null,
            error: {
              errorCode: "EXPORT_TOO_LARGE",
              errorMessage: "Export exceeds 2000 messages or 4 MiB",
              fieldErrors: {},
            },
          },
          413,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            successful: false,
            data: null,
            error: {
              errorCode: "CONFLICT",
              errorMessage: "Conversation changed during export",
              fieldErrors: {},
            },
          },
          409,
        ),
      );
    const api = createConversationLibraryApi({ fetcher, baseUrl: "" });

    await expect(
      api.exportConversation(tenantId, conversationPinned.conversationId, "json"),
    ).rejects.toMatchObject({ status: 413, errorCode: "EXPORT_TOO_LARGE" });

    await expect(
      api.exportConversation(tenantId, conversationPinned.conversationId, "txt"),
    ).rejects.toMatchObject({ status: 409, errorCode: "CONFLICT" });
  });

  it("scopes 429 Retry-After cooldowns strictly by tenantId", async () => {
    const otherTenantId = "676500000000000000000099";
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(
        {
          successful: false,
          data: null,
          error: { errorCode: "RATE_LIMITED", errorMessage: "Too many requests", fieldErrors: {} },
        },
        429,
        { "Retry-After": "30" },
      ),
    );
    const api = createConversationLibraryApi({ fetcher, baseUrl: "" });

    await expect(api.list(tenantId)).rejects.toMatchObject({ status: 429 });
    expect(api.getCooldownUntil(tenantId, "list")).toBeGreaterThan(Date.now());
    expect(api.getCooldownUntil(otherTenantId, "list")).toBeUndefined();
  });
});
