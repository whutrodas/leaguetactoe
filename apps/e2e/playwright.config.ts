import { defineConfig } from "@playwright/test";

const SERVER_PORT = 3101;
const WEB_PORT = 5174;
const WEB_URL = `http://localhost:${WEB_PORT}`;
const SERVER_URL = `http://localhost:${SERVER_PORT}`;

/**
 * Starts the built server and its own build of the web app on their own ports,
 * so the test doesn't clash with `npm run dev`. Run `npm run build` first for the
 * server. The web app is built into `apps/web/dist-e2e`, pointing at the test
 * server, so the normal `apps/web/dist` is left alone.
 */
export default defineConfig({
  testDir: "./tests",
  // Two players share one server, so tests run one at a time.
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: WEB_URL,
    // The test reads English labels (and maps them back with en.json), so the
    // browser must not pick another language from the machine's locale.
    locale: "en-US",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  webServer: [
    {
      command: "node apps/server/dist/index.js",
      cwd: "../..",
      url: `${SERVER_URL}/health`,
      env: {
        PORT: String(SERVER_PORT),
        HOST: "127.0.0.1",
        CORS_ORIGINS: WEB_URL,
        // Every run creates lobbies from the same address; the default of 5 a
        // minute would stop a repeated or longer run.
        LOBBY_CREATE_LIMIT: "1000",
      },
      reuseExistingServer: !process.env.CI,
    },
    {
      command: `npm run build -w @leaguetactoe/web -- --outDir dist-e2e && npm run preview -w @leaguetactoe/web -- --outDir dist-e2e --port ${WEB_PORT} --strictPort`,
      cwd: "../..",
      url: WEB_URL,
      env: { VITE_SERVER_URL: SERVER_URL },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
