import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.PLAYWRIGHT_PORT ?? 3102);
const baseURL = `http://127.0.0.1:${port}`;
const production = process.env.PLAYWRIGHT_PRODUCTION === "1";

const workers = process.env.PLAYWRIGHT_WORKERS
  ? Number(process.env.PLAYWRIGHT_WORKERS)
  : process.env.CI
  ? 1
  : 2;

// E2E runs against the dev server with the API fully mocked (page.route), so the suite is fast and
// deterministic and needs neither the FastAPI service nor an LLM key.
export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  workers,
  timeout: 60_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `node node_modules/next/dist/bin/next ${production ? "start" : "dev"} -p ${port}`,
    url: baseURL,
    reuseExistingServer: false,
    env: { NEXT_DIST_DIR: production ? ".next-p2-8-build" : ".next-e2e" },
    timeout: 120_000,
  },
});
