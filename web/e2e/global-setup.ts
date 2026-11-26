// SPDX-License-Identifier: GPL-3.0-or-later
// Writes the e2e basemap fixture where the e2e dev server serves /basemap/
// (MAPX_E2E_BASEMAP_DIR, set by playwright.config.ts). The server reads files
// per request, so the order against its start does not matter.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { basemapFixture } from './lib/basemap-fixture';

export default function globalSetup(): void {
  const dir = process.env.MAPX_E2E_BASEMAP_DIR;
  if (!dir) return; // External app under test: it serves its own basemap.
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'world.pmtiles'), basemapFixture());
}
