import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: /notifications\.fixture\.spec\.ts/,
  fullyParallel: false,
  outputDir: "../../.test-data/fe-notifications/browser",
  reporter: "list",
  use: { baseURL: "http://127.0.0.1:4177", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 4177 --strictPort",
    url: "http://127.0.0.1:4177",
    env: {
      VITE_REAL_AUTH_ENABLED: "true",
      VITE_DOCUMENT_READS_ENABLED: "true",
      VITE_NOTIFICATIONS_ENABLED: "true",
      VITE_PUBLIC_API_BASE_URL: "",
      DEV_GATEWAY_UPSTREAM: "",
      DEV_TLS_CERT_FILE: "",
      DEV_TLS_KEY_FILE: "",
    },
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
