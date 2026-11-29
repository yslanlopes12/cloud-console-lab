import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  timeout: 120000,
  outputDir: "test-results",
  use: {
    baseURL: process.env.SBG_E2E_BASE_URL,
    channel: process.env.SBG_E2E_CHANNEL || undefined,
    browserName: process.env.SBG_E2E_BROWSER === "firefox" ? "firefox" : "chromium",
    trace: "retain-on-failure",
    actionTimeout: 10000,
    navigationTimeout: 10000,
    viewport: { width: 1366, height: 768 },
    colorScheme: "light",
  },
});
