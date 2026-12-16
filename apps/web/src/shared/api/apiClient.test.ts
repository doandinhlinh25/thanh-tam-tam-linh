import { describe, expect, it, vi } from "vitest";
import { ApiError } from "./apiError";
import { requestApi } from "./apiClient";

const response = (body: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;

describe("gateway API envelope boundary", () => {
  it("returns data from the shared success envelope", async () => {
    const fetcher = vi.fn().mockResolvedValue(response({ successful: true, data: { id: "c-1" }, error: null }));
    const controller = new AbortController();
    await expect(requestApi<{ id: string }>("/public/courses", { signal: controller.signal, credentials: "omit" }, { baseUrl: "https://gateway.example.test", fetcher })).resolves.toEqual({ id: "c-1" });
    expect(fetcher).toHaveBeenCalledWith(new URL("/public/courses", "https://gateway.example.test"), expect.objectContaining({ credentials: "include", signal: controller.signal }));
  });

  it.each([200, 400, 401, 403, 409, 429, 503])("preserves shared API errors at HTTP %i", async (status) => {
    const fetcher = vi.fn().mockResolvedValue(response({ successful: false, data: null, error: { errorCode: "INVALID", errorMessage: "Invalid input", fieldErrors: { email: "Required" } } }, status));
    await expect(requestApi("/public/example", {}, { baseUrl: "https://gateway.example.test", fetcher })).rejects.toMatchObject({ kind: "api", status, message: "Invalid input", errorCode: "INVALID", fieldErrors: { email: "Required" } });
  });

  it("normalizes transport errors", async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error("socket"));
    await expect(requestApi("/public/example", {}, { baseUrl: "https://gateway.example.test", fetcher })).rejects.toMatchObject({ kind: "network" });
  });

  it("normalizes non-2xx HTTP responses separately from API envelope errors", async () => {
    const fetcher = vi.fn().mockResolvedValue(response({ successful: true, data: {}, error: null }, 503));
    await expect(requestApi("/public/example", {}, { baseUrl: "https://gateway.example.test", fetcher })).rejects.toMatchObject({ kind: "http", status: 503 });
  });

  describe.each([200, 503])("malformed bodies at HTTP %i", (status) => {
    const kind = status === 200 ? "invalid-response" : "http";

    it.each([
      { result: "not an envelope" },
      { successful: true, data: {}, error: {} },
      { successful: false, data: null, error: { errorCode: "INVALID", errorMessage: "Invalid input", fieldErrors: { email: 123 } } },
      { code: "success", account: { id: "auth-user" } },
    ])("rejects unsupported or malformed envelopes: %j", async (body) => {
      const fetcher = vi.fn().mockResolvedValue(response(body, status));
      await expect(requestApi("/public/example", {}, { baseUrl: "https://gateway.example.test", fetcher })).rejects.toMatchObject({ kind, status, errorCode: undefined, fieldErrors: {} });
    });

    it("sanitizes non-JSON proxy responses and retains HTTP context", async () => {
      const fetcher = vi.fn().mockResolvedValue({ ...response(null, status), json: async () => { throw new SyntaxError("<html>private upstream details</html>"); } });
      const result = requestApi("/public/example", {}, { baseUrl: "https://gateway.example.test", fetcher });
      await expect(result).rejects.toMatchObject({ kind, status });
      await expect(result).rejects.not.toHaveProperty("message", expect.stringContaining("private upstream"));
    });
  });

  it("does not fetch when the supplied signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort(new Error("custom cancellation reason"));
    const fetcher = vi.fn();
    await expect(requestApi("/public/example", { signal: controller.signal }, { baseUrl: "https://gateway.example.test", fetcher })).rejects.toMatchObject({ kind: "aborted", status: undefined });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("recognizes AbortError rejections without a supplied signal", async () => {
    const fetcher = vi.fn().mockRejectedValue(new DOMException("Cancelled", "AbortError"));
    await expect(requestApi("/public/example", {}, { baseUrl: "https://gateway.example.test", fetcher })).rejects.toMatchObject({ kind: "aborted", status: undefined });
  });

  it("distinguishes cancellation during fetch, including custom abort reasons", async () => {
    const controller = new AbortController();
    const fetcher = vi.fn<typeof fetch>().mockImplementation((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
    }));
    const result = requestApi("/public/example", { signal: controller.signal }, { baseUrl: "https://gateway.example.test", fetcher });
    const assertion = expect(result).rejects.toMatchObject({ kind: "aborted", status: undefined });
    controller.abort(new Error("custom cancellation reason"));
    await assertion;
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0][1]?.signal).toBe(controller.signal);
  });

  it.each([200, 503])("distinguishes cancellation during body read at HTTP %i", async (status) => {
    const controller = new AbortController();
    let notifyBodyRead!: () => void;
    const bodyRead = new Promise<void>((resolve) => { notifyBodyRead = resolve; });
    const fetcher = vi.fn().mockResolvedValue({
      ...response(null, status),
      json: () => new Promise((_resolve, reject) => {
        controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true });
        notifyBodyRead();
      }),
    });
    const result = requestApi("/public/example", { signal: controller.signal }, { baseUrl: "https://gateway.example.test", fetcher });
    const assertion = expect(result).rejects.toMatchObject({ kind: "aborted", status });
    await bodyRead;
    controller.abort(new Error("custom body cancellation reason"));
    await assertion;
  });

  it.each(["https://internal.example.test/health", "//evil.example/path", "/\\evil.example/path"])("rejects non-gateway paths before fetch: %s", async (path) => {
    const fetcher = vi.fn();
    await expect(requestApi(path, {}, { baseUrl: "https://gateway.example.test", fetcher })).rejects.toBeInstanceOf(ApiError);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
