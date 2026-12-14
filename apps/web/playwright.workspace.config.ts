import { defineConfig, devices } from "@playwright/test";
import { turn } from "./src/test/feedbackFixtures";

export default defineConfig({
  testDir: "./e2e", testMatch: ["workspace.fixture.spec.ts", "feedback.fixture.spec.ts"], reporter: "list",
  outputDir: "../../.test-data/frontend-dashboard-documents/browser",
  use: { baseURL: "http://127.0.0.1:4175", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 4175 --strictPort",
    env: { VITE_FEEDBACK_REVIEW_ENABLED: "true", VITE_FEEDBACK_SAMPLE_TURNS: JSON.stringify([turn]),
      VITE_REAL_AUTH_ENABLED: "true", VITE_DOCUMENT_READS_ENABLED: "true", VITE_PUBLIC_API_BASE_URL: "", DEV_GATEWAY_UPSTREAM: "", DEV_TLS_CERT_FILE: "", DEV_TLS_KEY_FILE: "" },
    url: "http://127.0.0.1:4175", reuseExistingServer: false, timeout: 30000,
  },
});
