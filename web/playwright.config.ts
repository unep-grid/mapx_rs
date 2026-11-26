// SPDX-License-Identifier: GPL-3.0-or-later
// End-to-end tests (docs/e2e.md). Headless Chromium.
//   MAPX_E2E_BASE_URL unset: starts this checkout's Vite dev server.
//   MAPX_E2E_BASE_URL=http://app.mapx.rs: tests the docker stack instead.
import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.MAPX_E2E_PORT ?? 4180);
const external = process.env.MAPX_E2E_BASE_URL;
const baseURL = external ?? `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  forbidOnly: true,
  fullyParallel: true,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL,
    headless: true,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Own port, never reused: a server from another checkout would be tested
  // by mistake.
  webServer: external
    ? undefined
    : {
        command: `npx --no-install vite --host 127.0.0.1 --port ${port} --strictPort`,
        url: baseURL,
        reuseExistingServer: false,
        timeout: 60_000,
      },
});
