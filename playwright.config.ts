import { defineConfig, devices } from "@playwright/test";
import { readE2EEnv } from "./e2e/env";
import { resolveTarget } from "./e2e/target";

const env = readE2EEnv();
const target = resolveTarget(env);
const ci = env.CI !== undefined;

const appEnv: Record<string, string> = target.convexUrl ? { VITE_CONVEX_URL: target.convexUrl } : {};

export default defineConfig({
  testDir: "e2e",
  outputDir: "e2e/.results/artifacts",
  workers: 1,
  fullyParallel: false,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 30_000 },
  reporter: ci ? [["github"], ["html", { open: "never", outputFolder: "e2e/.results/report" }]] : "list",
  use: {
    baseURL: target.baseUrl,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "npx tsx e2e/stub/main.ts",
      url: `http://127.0.0.1:${env.E2E_STUB_PORT}/health`,
      reuseExistingServer: !ci,
      gracefulShutdown: { signal: "SIGTERM", timeout: 2000 },
    },
    {
      command: `npx vite dev --port ${env.E2E_PORT} --strictPort`,
      url: target.baseUrl,
      env: appEnv,
      reuseExistingServer: !ci,
      timeout: 120_000,
    },
  ],
});
