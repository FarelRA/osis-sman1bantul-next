import { defineConfig } from "@playwright/test";
import fs from "node:fs";

// Local dev drives the system Helium browser (a Chromium fork), so no
// Playwright browser downloads land on this machine. CI has no Helium and falls back to the
// Playwright-managed Chromium installed by the workflow step.
const HELIUM_PATH = "/usr/bin/helium-browser";
const useHelium = fs.existsSync(HELIUM_PATH);

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  // E2E runs against the shared Convex dev deployment; allow retries in CI
  // so transient deployment/data races do not fail the whole gate.
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    ...(useHelium
      ? { launchOptions: { executablePath: HELIUM_PATH } }
      : {}),
  },
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: "pnpm dev",
        url: "http://localhost:3000",
        reuseExistingServer: true,
        timeout: 180_000,
      },
});
