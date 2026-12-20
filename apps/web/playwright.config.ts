import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  testIgnore: ["auth.fixture.spec.ts", "auth.live.spec.ts", "workspace.fixture.spec.ts", "personal-documents.fixture.spec.ts", "course-document-writes.fixture.spec.ts", "evaluation.fixture.spec.ts", "storage-quota.fixture.spec.ts", "notifications.fixture.spec.ts", "ai-usage.fixture.spec.ts", "activity-audit.fixture.spec.ts", "document-versions.fixture.spec.ts", "conversation-library.fixture.spec.ts"],
  outputDir: "../../.test-data/fe-auth-session/browser-demo",
  reporter: "list",
  use: { baseURL: "http://127.0.0.1:4173", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 4173 --strictPort",
    url: "http://127.0.0.1:4173",
    env: { VITE_REAL_AUTH_ENABLED: "false", VITE_PUBLIC_API_BASE_URL: "", DEV_GATEWAY_UPSTREAM: "", DEV_TLS_CERT_FILE: "", DEV_TLS_KEY_FILE: "" },
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
