import { defineConfig, devices } from "@playwright/test";
import { resolveGatewayOrigin } from "./src/shared/api/gatewayConfig.ts";

// Playwright 1.64 also captures failure ARIA snapshots independently of tracing.
// Set before workers/fixtures start; the artifact regression exercises the real runner.
process.env.PLAYWRIGHT_NO_COPY_PROMPT = "1";

// Explicit real target only. Default/fixture configs never collect this spec.
if (!process.env.FE_E2E_BASE_URL || !process.env.FE_E2E_EMAIL || !process.env.FE_E2E_PASSWORD) {
  throw new Error("BLOCKED: live smoke requires FE_E2E_BASE_URL, FE_E2E_EMAIL and FE_E2E_PASSWORD for an isolated issued account.");
}
const baseURL = resolveGatewayOrigin(process.env.FE_E2E_BASE_URL, "");
if (process.env.FE_E2E_API_ORIGIN) resolveGatewayOrigin(process.env.FE_E2E_API_ORIGIN, "");

export default defineConfig({
  testDir: "./e2e", testMatch: "auth.live.spec.ts",
  outputDir: "../../.test-data/fe-signup-gateway-config/browser-live",
  reporter: "line", workers: 1, retries: 0, timeout: 60_000,
  use: { baseURL, trace: "off", screenshot: "off", video: "off", ignoreHTTPSErrors: false },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
