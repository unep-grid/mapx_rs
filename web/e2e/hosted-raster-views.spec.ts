// SPDX-License-Identifier: GPL-3.0-or-later
// Hosted raster views (docs/hosted.md, "Rasters") against the stack, object
// store included: a publisher uploads a tiny GeoTIFF (fixtures/hosted/tiny.tif,
// made-up values), the API makes it a COG and a `vr` view; switched on, the
// view is read in byte ranges and coloured in a worker; its style window
// restyles it live and saves. The dev seed removes what the dev accounts uploaded.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { Page } from '@playwright/test';

import { waitForMap } from './lib/map';
import { signIn } from './lib/signin';
import { appErrors, expect, test } from './lib/test';

test.skip(
  Boolean(process.env.MAPX_E2E_BASE_URL),
  'needs the e2e dev server; unset MAPX_E2E_BASE_URL',
);

const PROJECT = 'MX-DEV-PUBLIC';
// Its own account: login codes are limited per address, and specs run in parallel.
const PUBLISHER = 'e2e-raster@mapx.test';
const TINY = readFileSync(
  fileURLToPath(new URL('../../fixtures/hosted/tiny.tif', import.meta.url)),
);

/** RGBA of the map's centre at the next frame (read while the frame is drawn). */
const centre = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number[]>((resolve, reject) => {
        const map = window.__mapx_map;
        if (!map) return reject(new Error('no map'));
        map.once('render', () => {
          const canvas = map.getCanvas();
          const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
          if (!gl) return reject(new Error('no gl'));
          const px = new Uint8Array(4);
          gl.readPixels(
            Math.floor(gl.drawingBufferWidth / 2),
            Math.floor(gl.drawingBufferHeight / 2),
            1,
            1,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            px,
          );
          resolve([...px]);
        });
        map.triggerRepaint();
      }),
  );

/** The tile URL template of the view's raster source. */
const tilesOf = (page: Page) =>
  page.evaluate(() => {
    const map = window.__mapx_map;
    const layer = map?.getStyle().layers.find((l) => /^mx-view:.*:raster$/.test(l.id));
    if (!map || !layer || !('source' in layer)) return '';
    const source = map.getStyle().sources[layer.source];
    return source && 'tiles' in source ? (source.tiles?.[0] ?? '') : '';
  });

test('a publisher uploads a GeoTIFF; its raster view draws and restyles', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = appErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/?project=${PROJECT}`);
  await waitForMap(page);
  await signIn(page, PUBLISHER);

  await page.getByRole('tab', { name: 'Toolbox' }).click();
  await page.getByRole('button', { name: 'Add a source layer' }).click();
  const manager = page.locator('[data-slot="upload-manager"]');
  await manager.locator('[data-slot="upload-input"]').setInputFiles({
    name: 'e2e tiny.tif',
    mimeType: 'image/tiff',
    buffer: TINY,
  });
  const item = manager.locator('[data-slot="upload-item"]').first();
  await item.getByRole('button', { name: 'Send e2e tiny' }).click();
  const notes = page.locator('[data-slot="notification-panel"] [data-slot="note"]');
  await expect(notes.filter({ hasText: 'e2e tiny.tif' }).first()).toHaveAttribute(
    'data-state',
    'done',
    { timeout: 90_000 },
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
  await page.evaluate(() => window.__mapx_map?.jumpTo({ center: [6.8, 46.5], zoom: 9 }));
  const basemap = JSON.stringify(await centre(page));
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await ranges;

  // The card shows the ramp of its palette and the ends of its domain.
  const card = page.locator('[data-slot="views-item"][data-state="checked"]').filter({
    hasText: /^e2e tiny/,
  });
  await expect(card.locator('[data-slot="ramp-legend"]')).toBeVisible({ timeout: 15_000 });

  // Over the fixture: the view's colours over the basemap.
  expect(await tilesOf(page)).toMatch(/^cog:\/\//);
  await expect
    .poll(async () => JSON.stringify(await centre(page)), { timeout: 30_000 })
    .not.toBe(basemap);
  const drawn = JSON.stringify(await centre(page));

  // Restyle: reversed palette, then relief over the ramp, live on the map, then saved.
  await card.getByRole('button', { name: 'Set the style of this view' }).click();
  const win = page.getByRole('dialog', { name: /^Set the style of this view : / });
  await win.getByRole('switch', { name: /Reverse the palette/ }).click();
  await expect.poll(() => tilesOf(page), { timeout: 10_000 }).toContain('reverse=true');
  await expect
    .poll(async () => JSON.stringify(await centre(page)), { timeout: 30_000 })
    .not.toBe(drawn);
  const reversed = JSON.stringify(await centre(page));
  await win.getByRole('radio', { name: 'Relief' }).click();
  await win.getByRole('switch', { name: /Colours of the ramp/ }).click();
  await expect.poll(() => tilesOf(page), { timeout: 10_000 }).toContain('hillshade');
  await expect
    .poll(async () => JSON.stringify(await centre(page)), { timeout: 30_000 })
    .not.toBe(reversed);
  await win.getByRole('button', { name: 'Save' }).click();
  await expect(win.getByRole('status')).toContainText(/Saved/, { timeout: 15_000 });
  await win.getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(win).toBeHidden();
  // Saved: the stored style keeps the relief and the reversed palette.
  await expect.poll(() => tilesOf(page), { timeout: 10_000 }).toContain('hillshade');
  expect(await tilesOf(page)).toContain('reverse=true');
  expect(errors).toEqual([]);
});
