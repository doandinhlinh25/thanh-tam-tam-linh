import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: ["conversation-library.fixture.spec.ts"],
  reporter: "list",
  outputDir: "../../.test-data/frontend-conversation-library/browser",
  use: { baseURL: "http://127.0.0.1:4179", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 4179 --strictPort",
    env: {
      VITE_REAL_AUTH_ENABLED: "true",
      VITE_CONVERSATION_LIBRARY_ENABLED: "true",
      VITE_DOCUMENT_READS_ENABLED: "false",
      VITE_PERSONAL_DOCUMENTS_ENABLED: "false",
      VITE_PUBLIC_API_BASE_URL: "",
      DEV_GATEWAY_UPSTREAM: "",
      DEV_TLS_CERT_FILE: "",
      DEV_TLS_KEY_FILE: "",
    },
    url: "http://127.0.0.1:4179",
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
