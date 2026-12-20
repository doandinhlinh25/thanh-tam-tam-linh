import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: ["document-versions.fixture.spec.ts"],
  reporter: "list",
  outputDir: "../../.test-data/frontend-document-versions/browser",
  use: { baseURL: "http://127.0.0.1:4176", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 4176 --strictPort",
    env: {
      VITE_REAL_AUTH_ENABLED: "true",
      VITE_DOCUMENT_READS_ENABLED: "true",
      VITE_DOCUMENT_VERSIONS_ENABLED: "true",
      VITE_PUBLIC_API_BASE_URL: "",
      DEV_GATEWAY_UPSTREAM: "",
      DEV_TLS_CERT_FILE: "",
      DEV_TLS_KEY_FILE: "",
    },
    url: "http://127.0.0.1:4176",
    reuseExistingServer: false,
    timeout: 30000,
  },
});
