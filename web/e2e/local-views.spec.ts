// SPDX-License-Identifier: GPL-3.0-or-later
// Local views (docs/views.md, "Local views"): a GeoJSON dropped on the map
// and a GPX picked in the Toolbox become views of the open project, drawn on
// the real map, kept in this browser across a reload, removed again; an
// unreadable file is told. Against the stack (the default project).
import type { Page } from '@playwright/test';

import { axeBuilder } from './lib/axe';
import { waitForMap } from './lib/map';
import { appErrors, expect, test } from './lib/test';

const LAKES = JSON.stringify({
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { name: 'Leman' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [6.1, 46.2],
            [6.9, 46.2],
            [6.9, 46.5],
            [6.1, 46.5],
            [6.1, 46.2],
          ],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: 'Neuchatel' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [6.6, 46.8],
            [7.0, 46.8],
            [7.0, 47.0],
            [6.6, 47.0],
            [6.6, 46.8],
          ],
        ],
      },
    },
  ],
});

const GPX = `<?xml version="1.0"?><gpx version="1.1" creator="e2e" xmlns="http://www.topografix.com/GPX/1/1">
<wpt lat="46.2" lon="6.1"><name>Geneva</name></wpt><wpt lat="46.95" lon="7.45"><name>Bern</name></wpt></gpx>`;

/** Drops files on the map region, as a browser drag does. */
async function drop(page: Page, files: { name: string; body: string }[]): Promise<void> {
  await page.evaluate((list) => {
    const region = document.querySelector('main');
    if (!region) throw new Error('no map region');
    const data = new DataTransfer();
    for (const f of list) data.items.add(new File([f.body], f.name));
    for (const type of ['dragenter', 'dragover', 'drop']) {
      region.dispatchEvent(
        new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }),
      );
    }
  }, files);
}

/** What this browser keeps: the light records (any features in them?) and the ids with features. */
async function stored(
  page: Page,
): Promise<{ titles: string[]; withFeatures: number; data: string[] }> {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const r = indexedDB.open('mapx-local-views');
        r.onerror = () => reject(new Error('indexeddb'));
        r.onsuccess = () => {
          const db = r.result;
          const tx = db.transaction(['views', 'data'], 'readonly');
          const views = tx.objectStore('views').getAll();
          const data = tx.objectStore('data').getAll();
          tx.oncomplete = () => {
            const records = views.result as { title: string; data: Record<string, unknown> }[];
            const blobs = data.result as { id: string; blob: unknown }[];
            db.close();
            resolve({
              titles: records.map((x) => x.title).sort(),
              withFeatures: records.filter((x) => 'geojson' in x.data).length,
              data: blobs.filter((b) => b.blob instanceof Blob).map((b) => b.id),
            });
          };
        };
      }),
  );
}

const views = (page: Page) => page.getByRole('list', { name: "Project's views" });
const card = (page: Page, title: string) => views(page).getByRole('article', { name: title });

/** Features drawn by local view layers, counted after the next frame (not at idle: tiles may keep the map busy). */
async function drawnLocal(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const map = window.__mapx_map;
        if (!map) throw new Error('no map');
        const count = () => {
          let n = 0;
          for (const layer of map.getStyle().layers) {
            if (/^mx-view:MX-GJ-[A-Z0-9]+:/.test(layer.id))
              n += map.queryRenderedFeatures({ layers: [layer.id] }).length;
          }
          resolve(n);
        };
        map.once('render', count);
        map.triggerRepaint();
      }),
  );
}

test('files dropped or picked become local views, kept in this browser until removed', async ({
  page,
}) => {
  const errors = appErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await waitForMap(page);
  await expect(views(page)).toBeVisible({ timeout: 15_000 });

  // Dropped on the map: listed first, on, drawn, the map moved there.
  await drop(page, [{ name: 'Swiss lakes.geojson', body: LAKES }]);
  const lakes = card(page, 'Swiss lakes');
  await expect(lakes).toBeVisible();
  await expect(lakes.locator('[aria-pressed]').first()).toHaveAttribute('aria-pressed', 'true');
  // Said in the notification panel, which opens on it (the one place notes show).
  const notes = page.locator('[data-slot="notification-panel"] [data-slot="note"]');
  await expect(
    notes.filter({ hasText: 'Swiss lakes added to the map, kept in this browser only' }),
  ).toBeVisible();
  await expect.poll(() => drawnLocal(page), { timeout: 20_000 }).toBeGreaterThan(0);
  // The map moves to the file (an animation).
  await expect
    .poll(async () => (await page.evaluate(() => window.__mapx_map?.getCenter()))?.lng ?? 0, {
      timeout: 10_000,
    })
    .toBeGreaterThan(6);
  expect((await page.evaluate(() => window.__mapx_map?.getCenter()))?.lng).toBeLessThan(7.1);

  // Unreadable: told, nothing added.
  await drop(page, [{ name: 'notes.txt', body: 'x' }]);
  await expect(
    notes.filter({ hasText: 'notes.txt: not a GeoJSON, KML, GPX or zipped shapefile' }).first(),
  ).toBeVisible();

  // Picked in the Toolbox (the keyboard way).
  await page.getByRole('tab', { name: 'Toolbox' }).click();
  await page
    .locator('[data-slot="local-files-input"]')
    .setInputFiles({ name: 'walk.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(GPX) });
  await page.getByRole('tab', { name: "Project's views" }).click();
  await expect(card(page, 'walk')).toBeVisible();

  // Kept as a light record and its features apart (read only when shown).
  expect(await stored(page)).toMatchObject({ titles: ['Swiss lakes', 'walk'], withFeatures: 0 });
  expect((await stored(page)).data).toHaveLength(2);

  // Kept across a reload, in this browser.
  await page.reload();
  await waitForMap(page);
  await expect(card(page, 'Swiss lakes')).toBeVisible({ timeout: 15_000 });
  await expect(card(page, 'walk')).toBeVisible();
  // Shown after the reload: its features read from this browser, drawn.
  const shownLakes = card(page, 'Swiss lakes').locator('[aria-pressed]').first();
  if ((await shownLakes.getAttribute('aria-pressed')) !== 'true') await shownLakes.click();
  await expect.poll(() => drawnLocal(page), { timeout: 20_000 }).toBeGreaterThan(0);
  const results = await axeBuilder(page).include('[data-slot="view-item"]').analyze();
  expect(results.violations).toEqual([]);

  // Removed from this browser: gone, and still gone after a reload.
  const walk = card(page, 'walk');
  await walk.locator('[aria-pressed]').first().click();
  await walk.getByRole('button', { name: 'Remove from this browser' }).click();
  await expect(walk).toHaveCount(0);
  await page.reload();
  await waitForMap(page);
  await expect(card(page, 'Swiss lakes')).toBeVisible({ timeout: 15_000 });
  await expect(card(page, 'walk')).toHaveCount(0);
  const lakesCard = card(page, 'Swiss lakes');
  await lakesCard.locator('[aria-pressed]').first().click();
  await lakesCard.getByRole('button', { name: 'Remove from this browser' }).click();
  await expect(lakesCard).toHaveCount(0);
  // Removed: its record and its features.
  expect(await stored(page)).toEqual({ titles: [], withFeatures: 0, data: [] });
  expect(errors).toEqual([]);
});

test('local views kept by an older version move their features apart, once, and still draw', async ({
  page,
}) => {
  const errors = appErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  const project = 'MX-DEV-PUBLIC';
  await page.goto(`/?project=${project}`);
  await waitForMap(page);
  await expect(views(page)).toBeVisible({ timeout: 15_000 });
  // A version 1 store (the features in the record), written before the app opens it.
  await page.evaluate(async (p) => {
    await new Promise<void>((resolve, reject) => {
      const del = indexedDB.deleteDatabase('mapx-local-views');
      del.onsuccess = () => resolve();
      del.onblocked = () => resolve();
      del.onerror = () => reject(new Error('delete'));
    });
    await new Promise<void>((resolve, reject) => {
      const r = indexedDB.open('mapx-local-views', 1);
      r.onupgradeneeded = () =>
        r.result.createObjectStore('views', { keyPath: 'id' }).createIndex('project', 'project');
      r.onerror = () => reject(new Error('open'));
      r.onsuccess = () => {
        const db = r.result;
        const tx = db.transaction('views', 'readwrite');
        tx.objectStore('views').put({
          id: 'MX-GJ-OLDVERSION',
          project: p,
          title: 'Old lakes',
          data: {
            geojson: {
              type: 'FeatureCollection',
              features: [
                {
                  type: 'Feature',
                  properties: { name: 'Leman' },
                  geometry: {
                    type: 'Polygon',
                    coordinates: [
                      [
                        [6.1, 46.2],
                        [6.9, 46.2],
                        [6.9, 46.5],
                        [6.1, 46.5],
                        [6.1, 46.2],
                      ],
                    ],
                  },
                },
              ],
            },
            geometry: 'polygon',
            extent: [6.1, 46.2, 6.9, 46.5],
            attributes: ['name'],
            count: 1,
            filename: 'Old lakes.geojson',
            addedAt: Date.now(),
          },
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
      };
    });
  }, project);
  await page.reload();
  await waitForMap(page);
  const old = card(page, 'Old lakes');
  await expect(old).toBeVisible({ timeout: 15_000 });
  expect(await stored(page)).toEqual({
    titles: ['Old lakes'],
    withFeatures: 0,
    data: ['MX-GJ-OLDVERSION'],
  });
  const toggle = old.locator('[aria-pressed]').first();
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click();
  await expect.poll(() => drawnLocal(page), { timeout: 20_000 }).toBeGreaterThan(0);
  await old.getByRole('button', { name: 'Remove from this browser' }).click();
  await expect(old).toHaveCount(0);
  expect(await stored(page)).toEqual({ titles: [], withFeatures: 0, data: [] });
  expect(errors).toEqual([]);
});
