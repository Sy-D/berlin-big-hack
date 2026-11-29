import { defineConfig, devices } from "@playwright/test";
import { authOrigin } from "./scripts/auth-e2e";

// The auth screens need the real API and Postgres, so they have their own server and config. Build
// first (`RENDERER=... bun run build`), then run with AUTH_E2E_DATABASE_URL set to a *_test
// database. The server resets that database on start.
export default defineConfig({
  testDir: "./e2e",
  testMatch: "*.auth.ts",
  workers: 1,
  // A test that needs a third authenticator code inside one 30 s window waits for the next.
  timeout: 90_000,
  use: {
    ...devices["Desktop Chrome"],
    baseURL: authOrigin,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "bun scripts/serve-auth.ts",
    url: `${authOrigin}/index.html`,
    reuseExistingServer: false,
  },
});
