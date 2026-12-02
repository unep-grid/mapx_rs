// SPDX-License-Identifier: GPL-3.0-or-later
// PMTiles views (docs/hosted.md) against the stack, object store included:
// a publisher uploads a tiny archive (fixtures/hosted/tiny.pmtiles, made-up
// features), its `vp` view joins the list, and switched on it is drawn
// from byte ranges of the file read through the API. The dev seed removes
// what the dev accounts uploaded.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { waitForMap } from './lib/map';
import { signIn } from './lib/signin';
import { appErrors, expect, test } from './lib/test';

test.skip(
  Boolean(process.env.MAPX_E2E_BASE_URL),
  'needs the e2e dev server; unset MAPX_E2E_BASE_URL',
);

const PROJECT = 'MX-DEV-PUBLIC';
// Its own account: login codes are limited per address, and specs run in parallel.
const PUBLISHER = 'e2e-hosted@mapx.test';
const TINY = readFileSync(
  fileURLToPath(new URL('../../fixtures/hosted/tiny.pmtiles', import.meta.url)),
);

test('a publisher uploads a PMTiles archive; its view draws from byte ranges', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = appErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/?project=${PROJECT}`);
  await waitForMap(page);
  await signIn(page, PUBLISHER);

  await page.getByRole('tab', { name: 'Toolbox' }).click();
  await page.getByRole('button', { name: 'Add a source layer' }).click();
  const manager = page.locator('[data-slot="upload-manager"]');
  await manager.locator('[data-slot="upload-input"]').setInputFiles({
    name: 'e2e tiny.pmtiles',
    mimeType: 'application/octet-stream',
    buffer: TINY,
  });
  const item = manager.locator('[data-slot="upload-item"]').first();
  await item.getByRole('button', { name: 'Send e2e tiny' }).click();
  const notes = page.locator('[data-slot="notification-panel"] [data-slot="note"]');
  await expect(notes.filter({ hasText: 'e2e tiny.pmtiles' }).first()).toHaveAttribute(
    'data-state',
    'done',
    { timeout: 60_000 },
  );
  await manager.getByRole('button', { name: 'Close', exact: true }).last().click();

  await page.getByRole('tab', { name: "Project's views" }).click();
  const views = page.getByRole('list', { name: "Project's views" });
  const toggle = views
    .locator('[data-nav][aria-pressed]')
    .filter({ hasText: /^e2e tiny/ })
    .first();
  await expect(toggle).toBeVisible({ timeout: 15_000 });
  const ranges = page.waitForResponse(
    (r) => /\/api\/projects\/[^/]+\/views\/[^/]+\/file$/.test(r.url()) && r.status() === 206,
  );
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await ranges;

  // Over the fixture: its features drawn from the layer `tiny`. Asked at each
  // poll with a repaint (a loaded machine delays MapLibre's 'idle').
  await page.evaluate(() => window.__mapx_map?.jumpTo({ center: [6.8, 46.5], zoom: 6 }));
  const drawn = () =>
    page.evaluate(() => {
      const map = window.__mapx_map;
      if (!map) throw new Error('no map');
      map.triggerRepaint();
      const layers = map
        .getStyle()
        .layers.filter((l) => 'source-layer' in l && l['source-layer'] === 'tiny')
        .map((l) => l.id);
      if (layers.length === 0) return [];
      return [
        ...new Set(map.queryRenderedFeatures({ layers }).map((f) => String(f.properties.name))),
      ].sort();
    });
  await expect.poll(drawn, { timeout: 30_000 }).toContain('alpha');
  expect(errors).toEqual([]);
});
