// SPDX-License-Identifier: GPL-3.0-or-later
// A large local view never blocks the page (docs/views.md, "Local views"):
// its features stay off the main thread when the project loads (light
// records listed, the GeoJSON kept as a Blob) and when it is drawn (vector
// tiles made in a worker). Long tasks are read from the browser itself.
import type { Page } from '@playwright/test';

import { waitForMap } from './lib/map';
import { appErrors, expect, test } from './lib/test';

/** Size of the dropped file, MB (MAPX_E2E_LOCAL_MB to try another). */
const MB = Number(process.env.MAPX_E2E_LOCAL_MB ?? 60);
/**
 * Longest main-thread tasks allowed, ms. Loading: the app starting (about
 * 100 ms with any file; a listed GeoJSON took 540 ms at 60 MB). Drawing:
 * MapLibre taking dense tiles from its worker (about 350 ms at 60 MB of
 * points; drawn from a GeoJSON source it took 1250 ms).
 */
const LOAD_MS = 300;
const DRAW_MS = 700;

const card = (page: Page, title: string) =>
  page.getByRole('list', { name: "Project's views" }).getByRole('article', { name: title });

/** Long tasks since the page started (`PerformanceObserver`, from an init script). */
const longTasks = (page: Page) =>
  page.evaluate(() => (window as unknown as { __longTasks: number[] }).__longTasks.slice());

test('a large local view loads with the project and draws without blocking the page', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = appErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    const w = window as unknown as { __longTasks: number[] };
    w.__longTasks = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__longTasks.push(Math.round(e.duration));
    }).observe({ type: 'longtask', buffered: true });
  });
  await page.goto('/');
  await waitForMap(page);

  // A large file of points, made in the page and dropped on the map (checked in a worker).
  await page.evaluate((mb) => {
    const parts = ['{"type":"FeatureCollection","features":['];
    let size = parts[0]?.length ?? 0;
    for (let i = 0; size < mb * 1024 * 1024; i++) {
      const f = `${i ? ',' : ''}{"type":"Feature","properties":{"kind":"k${i % 7}","n":${i}},"geometry":{"type":"Point","coordinates":[${(5 + (i % 4000) / 1000).toFixed(4)},${(45 + ((i * 7) % 3000) / 1000).toFixed(4)}]}}`;
      parts.push(f);
      size += f.length;
    }
    parts.push(']}');
    const data = new DataTransfer();
    data.items.add(new File(parts, 'e2e large.geojson'));
    const region = document.querySelector('main');
    for (const type of ['dragenter', 'dragover', 'drop'])
      region?.dispatchEvent(
        new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }),
      );
  }, MB);
  const large = card(page, 'e2e large');
  await expect(large).toBeVisible({ timeout: 120_000 });

  // The project loads again with it: listed without its features.
  await page.reload();
  await waitForMap(page);
  await expect(card(page, 'e2e large')).toBeVisible({ timeout: 30_000 });
  const onLoad = await longTasks(page);

  // Shown: drawn from tiles made in a worker.
  const toggle = card(page, 'e2e large').locator('[aria-pressed]').first();
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click();
  // Its tiles loaded (not queried meanwhile: a query of every drawn point is main-thread work of its own).
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const map = window.__mapx_map;
          const source = map
            ?.getStyle()
            .layers.find((l) => /^mx-view:MX-GJ-/.test(l.id) && 'source' in l);
          return Boolean(
            map &&
            source &&
            'source' in source &&
            map.isSourceLoaded(source.source) &&
            map.loaded(),
          );
        }),
      { timeout: 60_000 },
    )
    .toBe(true);
  const all = await longTasks(page);
  // Drawn (queried once measured).
  const drawn = await page.evaluate(() => {
    const map = window.__mapx_map;
    if (!map) return 0;
    const ids = map
      .getStyle()
      .layers.filter((l) => /^mx-view:MX-GJ-/.test(l.id))
      .map((l) => l.id);
    return map.queryRenderedFeatures({ layers: ids }).length;
  });
  expect(drawn).toBeGreaterThan(0);
  test.info().annotations.push({
    type: 'long tasks (ms)',
    description: `load ${JSON.stringify(onLoad)}; with drawing ${JSON.stringify(all)}`,
  });
  expect(Math.max(0, ...onLoad)).toBeLessThan(LOAD_MS);
  expect(Math.max(0, ...all.slice(onLoad.length))).toBeLessThan(DRAW_MS);

  await card(page, 'e2e large').getByRole('button', { name: 'Remove from this browser' }).click();
  await expect(card(page, 'e2e large')).toHaveCount(0);
  expect(errors).toEqual([]);
});
