import { defineConfig } from "@playwright/test";

import accounts, { accountsTestEnv } from "./playwright.accounts.config";

/** The alternate build differs from the baseline only in its Arabic font pack. */
export const alternateOrigin = "http://127.0.0.1:3102";

const servers = Array.isArray(accounts.webServer)
  ? accounts.webServer
  : [accounts.webServer!];

/** Version-capture renderer gate: the account suite's database and baseline
 * build, plus a second production build with another renderer lock. Both builds
 * are server startup, so each test still fits the two-minute test limit. */
export default defineConfig({
  ...accounts,
  grep: /@renderer-gate/,
  outputDir: "test-results/renderer",
  projects: accounts.projects?.filter(({ name }) => name === "chromium"),
  webServer: [
    ...servers,
    {
      command: "node tools/compiler-proof/multiscript/alternate-app.mjs",
      url: alternateOrigin,
      env: { ...accountsTestEnv, BETTER_AUTH_URL: alternateOrigin },
      reuseExistingServer: false,
      stdout: "pipe",
      stderr: "pipe",
      timeout: 600_000,
    },
  ],
});
