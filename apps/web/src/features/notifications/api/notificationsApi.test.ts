import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../../shared/api/apiError";
import {
  createNotificationsApi,
  describeNotificationError,
} from "./notificationsApi";
import { NotificationError } from "./notificationsApi.types";

const ID_1 = "a".repeat(64);
const ID_2 = "b".repeat(64);
const TENANT_ID = "1".repeat(24);
const COURSE_ID = "2".repeat(24);

function makeItem(overrides: Record<string, unknown> = {}) {
  return {
    id: ID_1,
    type: "document.completed",
    message: "Tài liệu đã xử lý xong.",
    tenantId: TENANT_ID,
    courseId: COURSE_ID,
    resourceId: "doc-123",
    occurredAt: "2026-12-19T10:00:00.000Z",
    createdAt: "2026-12-19T10:00:05.000Z",
    read: false,
    readAt: null,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

describe("notificationsApi", () => {
  it("lists notifications with query params, credentials, and no X-Tenant-Id header", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      jsonResponse({
        successful: true,
        error: null,
        data: { items: [makeItem()], nextCursor: "cursor-2" },
      }),
    );
    const api = createNotificationsApi({ fetcher });
    const page = await api.list({ limit: 20, unreadOnly: true, cursor: "cursor-1" });

    expect(page.items).toHaveLength(1);
    expect(page.items[0].id).toBe(ID_1);
    expect(page.nextCursor).toBe("cursor-2");

    const [url, init] = fetcher.mock.calls[0];
    expect(String(url)).toContain(
      "/api/v1/notifications?limit=20&unreadOnly=true&cursor=cursor-1",
    );
    expect(init.credentials).toBe("include");
    expect(new Headers(init.headers).has("X-Tenant-Id")).toBe(false);
  });

  it("supports empty page with non-null nextCursor (revoked rows omitted by backend)", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      jsonResponse({
        successful: true,
        error: null,
        data: { items: [], nextCursor: "next-opaque-cursor" },
      }),
    );
    const api = createNotificationsApi({ fetcher });
    const page = await api.list({ unreadOnly: true });
    expect(page).toEqual({ items: [], nextCursor: "next-opaque-cursor" });
  });

  it("rejects malformed notification payloads at runtime", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      jsonResponse({
        successful: true,
        error: null,
        data: { items: [makeItem({ id: "not-64-hex" })], nextCursor: null },
      }),
    );
    const api = createNotificationsApi({ fetcher });
    await expect(api.list()).rejects.toMatchObject({ kind: "invalid-response" });
  });

  it("fetches single notification detail via GET /api/v1/notifications/{id}", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      jsonResponse({
        successful: true,
        error: null,
        data: makeItem({ id: ID_2, type: "tenant.invitation", courseId: null }),
      }),
    );
    const api = createNotificationsApi({ fetcher });
    const item = await api.get(ID_2);
    expect(item.id).toBe(ID_2);
    expect(item.type).toBe("tenant.invitation");
    expect(item.courseId).toBeNull();
    expect(String(fetcher.mock.calls[0][0])).toMatch(
      new RegExp(`/api/v1/notifications/${ID_2}$`),
    );
  });

  it("rejects invalid notificationId before sending network requests", async () => {
    const fetcher = vi.fn();
    const api = createNotificationsApi({ fetcher });
    await expect(api.get("bad-id")).rejects.toMatchObject({
      status: 400,
      errorCode: "VALIDATION_FAILED",
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("fetches CSRF once per userId and sends PATCH with X-CSRF-Token", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ code: "success", csrfToken: "csrf-token-1" }))
      .mockResolvedValueOnce(
        jsonResponse({
          successful: true,
          error: null,
          data: makeItem({ read: true, readAt: "2026-12-19T10:05:00.000Z" }),
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          successful: true,
          error: null,
          data: makeItem({ read: false, readAt: null }),
        }),
      );
    const api = createNotificationsApi({ fetcher });

    const first = await api.setRead("user-1", ID_1, true);
    expect(first.read).toBe(true);
    const second = await api.setRead("user-1", ID_1, false);
    expect(second.read).toBe(false);

    // 1 CSRF GET + 2 PATCH calls
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(String(fetcher.mock.calls[0][0])).toContain("/api/v1/auth/csrf");
    expect(fetcher.mock.calls[1][1].method).toBe("PATCH");
    expect(new Headers(fetcher.mock.calls[1][1].headers).get("X-CSRF-Token")).toBe(
      "csrf-token-1",
    );
    expect(fetcher.mock.calls[1][1].body).toBe(JSON.stringify({ read: true }));
  });

  it("retries PATCH once with a fresh CSRF token on 403 CSRF_INVALID", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ code: "success", csrfToken: "stale-csrf" }))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            successful: false,
            data: null,
            error: {
              errorCode: "CSRF_INVALID",
              errorMessage: "CSRF token không hợp lệ",
              fieldErrors: {},
            },
          },
          403,
        ),
      )
      .mockResolvedValueOnce(jsonResponse({ code: "success", csrfToken: "fresh-csrf" }))
      .mockResolvedValueOnce(
        jsonResponse({
          successful: true,
          error: null,
          data: makeItem({ read: true, readAt: "2026-12-19T10:06:00.000Z" }),
        }),
      );
    const api = createNotificationsApi({ fetcher });
    const updated = await api.setRead("user-1", ID_1, true);
    expect(updated.read).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(new Headers(fetcher.mock.calls[3][1].headers).get("X-CSRF-Token")).toBe(
      "fresh-csrf",
    );
  });

  it("classifies contract errors cleanly without conflating 403/404/503 with session expiry", () => {
    expect(
      describeNotificationError(
        new NotificationError("off", "api", 403, "FEATURE_DISABLED"),
      ).category,
    ).toBe("feature-disabled");
    expect(
      describeNotificationError(
        new NotificationError("expired", "api", 401, "SESSION_INVALID"),
      ).category,
    ).toBe("session-invalid");
    expect(
      describeNotificationError(
        new NotificationError("gone", "api", 404, "RESOURCE_NOT_FOUND"),
      ).category,
    ).toBe("not-found");
    expect(
      describeNotificationError(
        new NotificationError("down", "api", 503, "DEPENDENCY_UNAVAILABLE"),
      ),
    ).toMatchObject({ category: "retryable", canRetry: true });
    expect(
      describeNotificationError(
        new NotificationError("timeout", "api", 504, "DEPENDENCY_TIMEOUT"),
      ),
    ).toMatchObject({ category: "retryable", canRetry: true });
    expect(
      describeNotificationError(
        new NotificationError("origin", "api", 403, "ORIGIN_INVALID"),
      ),
    ).toMatchObject({ category: "origin-invalid", canRetry: false });
    expect(
      describeNotificationError(new ApiError("offline", "network")),
    ).toMatchObject({
      category: "retryable",
      canRetry: true,
      message: expect.stringContaining("kiểm tra mạng"),
    });
  });

  it("validates list limit/cursor bounds, enforces 1x-only CSRF retry, and clears cached CSRF", async () => {
    const fetcher = vi.fn();
    const api = createNotificationsApi({ fetcher });
    await expect(api.list({ limit: 0 })).rejects.toMatchObject({ errorCode: "VALIDATION_FAILED" });
    await expect(api.list({ limit: 51 })).rejects.toMatchObject({ errorCode: "VALIDATION_FAILED" });
    await expect(api.list({ cursor: "x".repeat(513) })).rejects.toMatchObject({ errorCode: "VALIDATION_FAILED" });
    expect(fetcher).not.toHaveBeenCalled();

    const csrfFailure = () =>
      jsonResponse(
        {
          successful: false,
          data: null,
          error: { errorCode: "CSRF_INVALID", errorMessage: "CSRF invalid", fieldErrors: {} },
        },
        403,
      );
    fetcher
      .mockResolvedValueOnce(jsonResponse({ code: "success", csrfToken: "t1" }))
      .mockResolvedValueOnce(csrfFailure())
      .mockResolvedValueOnce(jsonResponse({ code: "success", csrfToken: "t2" }))
      .mockResolvedValueOnce(csrfFailure());

    await expect(api.setRead("user-1", ID_1, true)).rejects.toMatchObject({
      status: 403,
      errorCode: "CSRF_INVALID",
    });
    // Exactly 2 CSRF fetches + 2 PATCH attempts (no infinite loop)
    expect(fetcher).toHaveBeenCalledTimes(4);

    // Clearing cache forces a fresh CSRF fetch on next setRead
    fetcher
      .mockResolvedValueOnce(jsonResponse({ code: "success", csrfToken: "t3" }))
      .mockResolvedValueOnce(
        jsonResponse({ successful: true, error: null, data: makeItem({ read: true }) }),
      );
    api.clearCsrfCache("user-1");
    await api.setRead("user-1", ID_1, true);
    expect(new Headers(fetcher.mock.calls[5][1].headers).get("X-CSRF-Token")).toBe("t3");
  });
});
