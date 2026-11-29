import { defineConfig, devices } from "@playwright/test";
import { opsOrigin } from "./scripts/ops-e2e";

// The operator board needs the real API and Postgres, so it has its own server and config. Build
// first (`RENDERER=... bun run build`), then run with OPS_E2E_DATABASE_URL set to a *_test database.
// The server resets that database on start.
export default defineConfig({
  testDir: "./e2e",
  testMatch: "*.ops.ts",
  workers: 1,
  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 1440, height: 1000 },
    // http://localhost is a secure context, so the Secure __Host- session cookie round-trips.
    baseURL: opsOrigin,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "bun scripts/serve-ops.ts",
    url: `${opsOrigin}/index.html`,
    reuseExistingServer: false,
  },
});
