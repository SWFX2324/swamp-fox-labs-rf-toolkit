// Browser tests that open every page of the built app and fail on a script
// error or a page that renders nothing. They run against the production build
// (vite preview), in the Chrome that's already installed (on GitHub's build
// machines it comes preinstalled), at a desktop size and a phone size.

import { defineConfig, devices } from "@playwright/test";

const PORT = 4174;
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.e2e.ts",
  fullyParallel: true,
  forbidOnly: !!env.CI,
  retries: env.CI ? 1 : 0,
  reporter: env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: "chrome",
    // The app's offline service worker would serve old copies between runs.
    serviceWorkers: "block",
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["Pixel 7"], channel: "chrome" } },
  ],
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/swamp-fox-labs-rf-toolkit/`,
    reuseExistingServer: !env.CI,
    timeout: 60_000,
  },
});
