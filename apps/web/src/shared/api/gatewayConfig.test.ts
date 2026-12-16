import { afterEach, expect, it, vi } from "vitest";
import { resolveGatewayOrigin } from "./gatewayConfig";
import { sendHttp } from "./httpTransport";

afterEach(() => vi.unstubAllEnvs());
it.each([undefined, "", "  \n "])("uses the browser origin for an unset or empty public URL %j", value => {
  expect(resolveGatewayOrigin(value, "http://localhost:3000")).toBe("http://localhost:3000");
});
it.each([
  [" https://GATEWAY.example.test:443/ ", "https://gateway.example.test"],
  ["http://localhost:8000", "http://localhost:8000"],
  ["http://[::1]:8000", "http://[::1]:8000"],
])("normalizes an explicit gateway origin %s", (input, expected) => {
  expect(resolveGatewayOrigin(input, "https://frontend.example.test")).toBe(expected);
});
it.each([
  "file:///private", "javascript:alert(1)", "//gateway.example.test", "/api", "invalid-url",
  "https://user:secret@gateway.example.test", "https://gateway.example.test/api", "https://gateway.example.test/?query",
  "https://gateway.example.test/#token", "https://gateway.example.test/?", "https://gateway.example.test/#",
  "https://gateway.example.test:99999", "https:\\gateway.example.test", "https://gateway.\nexample.test",
])("rejects an unusable origin before requests: %s", input => {
  expect(() => resolveGatewayOrigin(input, "http://localhost:3000")).toThrow();
});
it.each(["", "   "])("falls back to same origin through the real transport for VITE_PUBLIC_API_BASE_URL=%j", async value => {
  vi.stubEnv("VITE_PUBLIC_API_BASE_URL", value);
  const fetcher = vi.fn().mockResolvedValue(new Response());
  await sendHttp("/api/v1/auth/me", {}, { fetcher });
  expect(String(fetcher.mock.calls[0][0])).toBe(new URL("/api/v1/auth/me", window.location.origin).href);
  expect(fetcher.mock.calls[0][1]).toMatchObject({ credentials: "include", redirect: "error" });
});
