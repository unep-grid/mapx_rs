// SPDX-License-Identifier: GPL-3.0-or-later
// End-to-end tests (docs/e2e.md). Headless Chromium.
//   MAPX_E2E_BASE_URL unset: starts this checkout's Vite dev server in e2e
//   mode (map test hook) with a generated basemap fixture at /basemap/.
//   MAPX_E2E_BASE_URL=http://app.mapx.rs: tests the docker stack instead.
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.MAPX_E2E_PORT ?? 4180);
const external = process.env.MAPX_E2E_BASE_URL;
const baseURL = external ?? `http://127.0.0.1:${port}`;
// Basemap fixture (e2e/lib/basemap-fixture.ts), outside the repo; read by
// global-setup.ts, served by the dev server instead of .basemap/.
const basemapDir = join(tmpdir(), `mapx-e2e-basemap-${port}`);
if (!external) process.env.MAPX_E2E_BASEMAP_DIR = basemapDir;

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  globalSetup: './e2e/global-setup.ts',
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
        command: `npx --no-install vite --mode e2e --host 127.0.0.1 --port ${port} --strictPort`,
        env: { MAPX_BASEMAP_DIR: basemapDir },
        url: baseURL,
        reuseExistingServer: false,
        timeout: 60_000,
      },
});
