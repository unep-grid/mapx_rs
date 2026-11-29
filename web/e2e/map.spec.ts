// SPDX-License-Identifier: GPL-3.0-or-later
// The map with the MapX style (D-14), offline against the asset stand-in
// (lib/assets.ts): requests stay on the asset store, labels follow the
// language switch, the theme toggles restyle interface and map in place, and
// the choice survives a reload. The live check (MAPX_E2E_LIVE=1) reads the
// real MapX asset store through the same route.
import type { Page } from '@playwright/test';

import { getTheme, type ThemeId } from '../src/mapx-style/themes';
import { E2E_ASSET_BASE, THIRD_PARTY_HOSTS } from './lib/assets';
import { idle, mapPixel, rgb, waitForMap } from './lib/map';
import { appErrors, expect, test } from './lib/test';

test.skip(
  Boolean(process.env.MAPX_E2E_BASE_URL),
  'needs the e2e dev server (map hook, asset stand-in); unset MAPX_E2E_BASE_URL',
);
test.use({ viewport: { width: 1600, height: 1000 } });

async function open(page: Page, hash = '#map=2/0/0'): Promise<string[]> {
  const errors = appErrors(page);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(`/${hash}`);
  await waitForMap(page);
  return errors;
}

const water = (id: ThemeId) => rgb(getTheme(id).colors.mx_map_water.color);
const land = (id: ThemeId) => rgb(getTheme(id).colors.mx_map_background.color);
const uiBackground = (id: ThemeId) => rgb(getTheme(id).colors.mx_ui_background.color);

test('the map reads only the MapX asset store and the style tile hosts; no RTL plugin', async ({
  page,
}) => {
  const hosts = new Set<string>();
  page.on('request', (r) => hosts.add(new URL(r.url()).host));
  const errors = await open(page);
  await idle(page);
  const allowed = new Set([
    new URL(page.url()).host,
    new URL(E2E_ASSET_BASE).host,
    ...THIRD_PARTY_HOSTS,
  ]);
  expect(
    [...hosts].filter((h) => !allowed.has(h)),
    'unexpected hosts',
  ).toEqual([]);
  expect([...hosts]).toContain(new URL(E2E_ASSET_BASE).host);
  expect(errors).toEqual([]);
  expect(
    await page.evaluate(() => window.__mapx_map?.getStyle().sources.protomaps_basemap),
  ).toMatchObject({
    url: `pmtiles://${E2E_ASSET_BASE}/layers/protomaps_basemap__v0.pmtiles`,
  });
});

test('UN boundaries by default, with the MapX attribution line', async ({ page }) => {
  await open(page);
  const visibility = await page.evaluate(() => ({
    un: window.__mapx_map?.getLayoutProperty('boundary_un_1', 'visibility'),
    osm: window.__mapx_map?.getLayoutProperty('boundary_osm', 'visibility'),
    wmo: window.__mapx_map?.getLayoutProperty('wmo_borders_line', 'visibility'),
  }));
  expect(visibility).toEqual({ un: 'visible', osm: 'none', wmo: 'none' });
  await expect(page.locator('[data-slot="map-attribution"]')).toContainText('© UNEP/GRID MapX');
  await expect(page.locator('[data-slot="map-attribution"]')).toContainText('© UN Geospatial');
  await expect(page.locator('[data-slot="map-attribution"]')).toContainText(
    '© OpenStreetMap contributors',
  );
});

test('map labels follow the language switch, live, on the same map', async ({ page }) => {
  await open(page);
  await page.evaluate(() => (window.__mapx_before = window.__mapx_map));
  const field = () =>
    page.evaluate(() =>
      JSON.stringify(window.__mapx_map?.getLayoutProperty('country_un_0_label_0', 'text-field')),
    );
  expect(await field()).toContain('"name:en"');
  for (const [lang, key] of [
    ['fr', 'name:fr'],
    ['ar', 'name:ar'],
    ['zh', 'name:zh'],
  ] as const) {
    await page
      .locator('select')
      .filter({ has: page.locator(`option[value="${lang}"]`) })
      .first()
      .selectOption(lang);
    await expect.poll(field).toContain(`["get","${key}"]`);
  }
  expect(await page.evaluate(() => window.__mapx_before === window.__mapx_map)).toBe(true);
});

test('theme toggles restyle interface and map in place, and persist', async ({ page }) => {
  const errors = await open(page);
  await page.evaluate(() => {
    window.__mapx_before = window.__mapx_map;
    window.__mapx_events = [];
    for (const type of ['load', 'style.load'] as const)
      window.__mapx_map?.on(type, () => window.__mapx_events?.push(type));
  });
  const html = page.locator('html');
  const bodyBg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

  await expect(html).toHaveAttribute('data-mx-theme', 'color_light');
  expect(await mapPixel(page, 0.25, 0.5), 'open sea, color_light').toBe(water('color_light'));
  expect(await mapPixel(page, 0.75, 0.5), 'land, color_light').toBe(land('color_light'));
  expect(await bodyBg()).toBe(uiBackground('color_light'));

  await page.getByRole('button', { name: 'Toggle dark theme' }).click();
  await expect(html).toHaveAttribute('data-mx-theme', 'color_dark');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  expect(await mapPixel(page, 0.25, 0.5), 'open sea, color_dark').toBe(water('color_dark'));
  expect(await mapPixel(page, 0.75, 0.5), 'land, color_dark').toBe(land('color_dark'));
  expect(await bodyBg()).toBe(uiBackground('color_dark'));

  await page.getByRole('button', { name: 'Toggle water theme' }).click();
  await expect(html).toHaveAttribute('data-mx-theme', 'tree_dark');
  await page.getByRole('button', { name: 'Toggle vegetation cover theme' }).click();
  await expect(html).toHaveAttribute('data-mx-theme', 'classic_dark');
  expect(await mapPixel(page, 0.25, 0.5), 'open sea, classic_dark').toBe(water('classic_dark'));

  expect(
    await page.evaluate(() => window.__mapx_before === window.__mapx_map),
    'same map instance',
  ).toBe(true);
  expect(await page.evaluate(() => window.__mapx_events), 'no style reload').toEqual([]);
  expect(errors).toEqual([]);

  await page.reload();
  await waitForMap(page);
  await expect(html).toHaveAttribute('data-mx-theme', 'classic_dark');
  expect(await mapPixel(page, 0.25, 0.5), 'restored after reload').toBe(water('classic_dark'));
});

test('live: the real MapX basemap renders (MAPX_E2E_LIVE=1)', async ({ page }) => {
  test.skip(process.env.MAPX_E2E_LIVE !== '1', 'needs the internet; set MAPX_E2E_LIVE=1');
  // Forward the stand-in base to the real asset store (D-14).
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.route(`${E2E_ASSET_BASE}/**`, async (route) => {
    const response = await route.fetch({
      url: route.request().url().replace(E2E_ASSET_BASE, 'https://api.mapx.org/s3'),
    });
    await route.fulfill({ response });
  });
  await open(page, '#map=4/46.2/6.1');
  await idle(page);
  const count = await page.evaluate(
    () =>
      window.__mapx_map?.queryRenderedFeatures({
        layers: ['earth', 'boundary_un_1', 'country_un_0_label_0'].filter((id) =>
          window.__mapx_map?.getLayer(id),
        ),
      }).length ?? 0,
  );
  expect(count, 'rendered basemap features').toBeGreaterThan(0);
});
