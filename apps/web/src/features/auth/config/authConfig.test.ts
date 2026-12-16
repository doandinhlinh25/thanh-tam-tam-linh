import { expect, it } from "vitest";
import { readAuthConfig } from "./authConfig";
it("requires explicit activation, with no demo credential fallback", () => {
  for (const value of [undefined, "", "false", "TRUE", "1"]) expect(readAuthConfig({ VITE_REAL_AUTH_ENABLED: value }).enabled).toBe(false);
  expect(readAuthConfig({ VITE_REAL_AUTH_ENABLED: "true" }).enabled).toBe(true);
});
