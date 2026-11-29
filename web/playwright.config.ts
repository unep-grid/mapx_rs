// SPDX-License-Identifier: GPL-3.0-or-later
// End-to-end tests (docs/e2e.md). Headless Chromium.
//   MAPX_E2E_BASE_URL unset: starts this checkout's Vite dev server in e2e
//   mode (map test hook); map assets are read from E2E_ASSET_BASE, answered
//   offline by e2e/lib/assets.ts (routeAssets).
//   MAPX_E2E_BASE_URL=http://app.mapx.rs: tests the docker stack instead.
import { defineConfig, devices } from '@playwright/test';

import { E2E_ASSET_BASE } from './e2e/lib/assets';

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
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: /\.perf\.spec\.ts$/ },
    // Timings (long tasks): after the others, alone, not sharing the machine with them.
    {
      name: 'perf',
      use: { ...devices['Desktop Chrome'] },
      testMatch: /\.perf\.spec\.ts$/,
      dependencies: ['chromium'],
    },
  ],
  // Own port, never reused: a server from another checkout would be tested
  // by mistake.
  webServer: external
    ? undefined
    : {
        command: `npx --no-install vite --mode e2e --host 127.0.0.1 --port ${port} --strictPort`,
        env: { VITE_MAPX_ASSET_BASE_URL: E2E_ASSET_BASE },
        url: baseURL,
        reuseExistingServer: false,
        timeout: 60_000,
      },
});
