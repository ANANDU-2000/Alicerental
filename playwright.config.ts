import { defineConfig, devices } from "@playwright/test";

/**
 * Browser tests. They run against a throwaway demo copy (DEMO_MODE=1, its own DB_SCHEMA),
 * never against the live app. CI starts that copy itself; locally, start one and set
 * E2E_BASE_URL. The tests refuse to run if the page doesn't say it is a test copy.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3100",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    timezoneId: "Asia/Kolkata",
    locale: "en-IN",
  },
  projects: [
    { name: "workflows", testMatch: /workflows\.spec\.ts/, use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "permissions", testMatch: /permissions\.spec\.ts/, use: { ...devices["Desktop Chrome"] } },
    { name: "a11y", testMatch: /a11y\.spec\.ts/, use: { ...devices["Desktop Chrome"] } },
    { name: "layout", testMatch: /layout\.spec\.ts/, use: { ...devices["Desktop Chrome"] } },
  ],
});
