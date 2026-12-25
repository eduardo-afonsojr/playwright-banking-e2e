import { mkdirSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.BASE_URL ?? "http://localhost:3000";

// macOS 27 denies Firefox its default data folder when it is started from a
// terminal, and every launch hangs. A folder of its own avoids that. See
// https://github.com/microsoft/playwright/issues/42768
const firefoxEnv = { ...process.env };
if (process.platform === "darwin") {
  firefoxEnv.CFFIXED_USER_HOME = join(tmpdir(), "playwright-firefox-home");
  mkdirSync(firefoxEnv.CFFIXED_USER_HOME, { recursive: true });
}

export default defineConfig({
  testDir: "./e2e",
  // Every spec file runs in parallel; tests within a file too.
  fullyParallel: true,
  // Guard against accidentally committed test.only.
  forbidOnly: !!process.env.CI,
  // One retry in CI so the trace-on-first-retry artifact gets captured for
  // genuinely flaky failures; locally a failure should fail loudly.
  retries: process.env.CI ? 1 : 0,
  // The retry is there to collect the trace, not to hide the problem: a test
  // that only passes the second time still fails the pipeline.
  failOnFlakyTests: !!process.env.CI,
  // CI runs sharded, so each shard emits a blob report; a follow-up CI job
  // merges the blobs into the single HTML report published as an artifact.
  reporter: process.env.CI
    ? [["list"], ["blob"], ["github"]]
    : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "setup",
      testMatch: /.*\.setup\.ts/,
    },
    {
      name: "chromium",
      testMatch: /.*\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["setup"],
    },
    {
      name: "firefox",
      testMatch: /.*\.spec\.ts/,
      use: {
        ...devices["Desktop Firefox"],
        launchOptions: { env: firefoxEnv },
      },
      dependencies: ["setup"],
    },
    {
      // The engine behind Safari.
      name: "webkit",
      testMatch: /.*\.spec\.ts/,
      use: { ...devices["Desktop Safari"] },
      dependencies: ["setup"],
    },
    {
      // The whole suite again on a phone (360px wide, touch), so a layout
      // that hides a control breaks the journey that needs it.
      name: "mobile",
      testMatch: /.*\.spec\.ts/,
      use: { ...devices["Galaxy S24"] },
      dependencies: ["setup"],
    },
  ],
  webServer: {
    // CI builds the app first and runs the production server; locally the
    // dev server is reused if one is already running.
    command: process.env.CI ? "npm run start" : "npm run dev",
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
