// SPDX-License-Identifier: GPL-3.0-or-later
// Map shell (/): the map fills the page; menu bar, side panels and toolbox
// float over it. Checked at phone (400 px) and desktop (1440 px) widths, in
// light and dark, with and without the development basemap files (the
// style must load either way). Needs the dev-build test hook
// window.__mapx_map (docs/map.md).
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import type { Map as MaplibreMap } from 'maplibre-gl';

import { themes } from '../src/theme/tokens';

declare global {
  interface Window {
    __mapx_map?: MaplibreMap;
    __mapx_before?: MaplibreMap;
    __mapx_events?: string[];
  }
}

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const VIEWPORTS = { narrow: { width: 400, height: 800 }, desktop: { width: 1440, height: 900 } } as const;

const rgb = (hex: string): string => {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};

/** Opens the shell and waits until the map style is in (layers queryable). */
async function openShell(page: Page, path = '/'): Promise<string[]> {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  await page.emulateMedia({ colorScheme: 'light' });
  const response = await page.goto(path);
  expect(response?.ok(), 'shell responds with 2xx').toBe(true);
  await waitForMap(page);
  return errors;
}

async function waitForMap(page: Page): Promise<void> {
  // First full render done ('load' fired): later events are the theme switch's.
  await expect(page.locator('[data-map-state="loaded"]')).toBeAttached({ timeout: 20_000 });
  await page.waitForFunction(() => window.__mapx_map?.getLayer('water') !== undefined);
}

async function axe(page: Page, label: string): Promise<void> {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const result = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const lines = result.violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`));
  expect(lines, `axe violations (${label})`).toEqual([]);
}

async function noHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    body: document.body.scrollWidth - document.body.clientWidth,
  }));
  expect(overflow, 'horizontal overflow').toEqual({ doc: 0, body: 0 });
}

async function mapCanvasVisible(page: Page): Promise<void> {
  const canvas = page.locator('canvas.maplibregl-canvas');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  const vp = page.viewportSize();
  expect({ x: box?.x, y: box?.y, width: box?.width, height: box?.height }, 'canvas fills the viewport').toEqual({ x: 0, y: 0, ...vp });
}

/** Every visible control has a target of at least 24 × 24 CSS px (WCAG 2.5.8). */
async function targetsAtLeast24(page: Page): Promise<void> {
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('button, select, [role="separator"], input')]
      .filter((el) => el.offsetParent !== null && !el.closest('[data-slot="map"]'))
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width < 24 || r.height < 24)
      .map(({ el, r }) => `${el.getAttribute('aria-label') ?? el.textContent}: ${r.width}x${r.height}`),
  );
  expect(small, 'targets under 24 px').toEqual([]);
}

async function setTheme(page: Page, name: 'Light' | 'Dark', narrow: boolean): Promise<void> {
  if (narrow) await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('group', { name: 'Colour theme' }).getByRole('button', { name }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', name.toLowerCase());
  if (narrow) await page.keyboard.press('Escape');
}

for (const [size, viewport] of Object.entries(VIEWPORTS)) {
  const narrow = size === 'narrow';

  test(`${size}: the map fills the page, nothing overflows, axe passes in both themes`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    const errors = await openShell(page);
    await mapCanvasVisible(page);
    await noHorizontalOverflow(page);
    await expect(page.getByRole('heading', { level: 1, name: 'MapX' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Controls panel' })).toBeVisible();
    await targetsAtLeast24(page);
    await axe(page, `${size} light`);
    await testInfo.attach(`shell-${size}-light.png`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

    if (narrow) {
      await page.getByRole('button', { name: "Project's views" }).click();
      await expect(page.getByRole('region', { name: "Project's views" })).toBeVisible();
      await noHorizontalOverflow(page);
      await targetsAtLeast24(page);
      await axe(page, `${size} light, views sheet open`);
      await testInfo.attach(`shell-${size}-views-sheet.png`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
      await page.keyboard.press('Escape');
    }

    await setTheme(page, 'Dark', narrow);
    await axe(page, `${size} dark`);
    await testInfo.attach(`shell-${size}-dark.png`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
    await noHorizontalOverflow(page);
    expect(errors, 'console errors').toEqual([]);
  });
}

test('the theme switch recolours the shell and the basemap without reloading the map', async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.desktop);
  await openShell(page);
  const menuBar = page.locator('[data-slot="menu-bar"]');
  await expect(menuBar).toHaveCSS('background-color', rgb(themes.light.color.card));
  const paint = () =>
    page.evaluate(() => ({
      background: window.__mapx_map?.getPaintProperty('background', 'background-color'),
      water: window.__mapx_map?.getPaintProperty('water', 'fill-color'),
    }));
  expect(await paint()).toEqual({ background: themes.light.map.land, water: themes.light.map.water });

  await page.evaluate(() => {
    const map = window.__mapx_map;
    if (!map) throw new Error('no map');
    window.__mapx_before = map;
    window.__mapx_events = [];
    for (const type of ['load', 'style.load'] as const) map.on(type, () => window.__mapx_events?.push(type));
  });

  await setTheme(page, 'Dark', false);
  await expect(menuBar).toHaveCSS('background-color', rgb(themes.dark.color.card));
  await expect.poll(paint).toEqual({ background: themes.dark.map.land, water: themes.dark.map.water });
  const after = await page.evaluate(() => ({
    same: window.__mapx_map === window.__mapx_before,
    events: window.__mapx_events,
    canvases: document.querySelectorAll('canvas.maplibregl-canvas').length,
  }));
  expect(after, 'same map, no new style or load').toEqual({ same: true, events: [], canvases: 1 });

  await setTheme(page, 'Light', false);
  await expect.poll(paint).toEqual({ background: themes.light.map.land, water: themes.light.map.water });
});

test('the map position goes into the URL hash and is restored on reload', async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.desktop);
  await openShell(page, '/#map=5/10/20');
  const center = () =>
    page.evaluate(() => {
      const map = window.__mapx_map;
      return map ? { zoom: map.getZoom(), lat: map.getCenter().lat, lng: map.getCenter().lng } : null;
    });
  expect(await center()).toEqual({ zoom: 5, lat: 10, lng: 20 });

  await page.evaluate(() => window.__mapx_map?.jumpTo({ center: [6.1432, 46.2044], zoom: 9 }));
  await expect.poll(() => page.evaluate(() => window.location.hash)).toBe('#map=9/46.204/6.143');
  await page.reload();
  await waitForMap(page);
  const restored = await center();
  expect(restored?.zoom).toBe(9);
  expect(restored?.lat).toBeCloseTo(46.204, 3);
  expect(restored?.lng).toBeCloseTo(6.143, 3);

  // An invalid hash falls back to the default view, without errors.
  await page.goto('about:blank');
  await page.goto('/#map=99/x/1');
  await waitForMap(page);
  expect((await center())?.zoom).toBe(2);
});

test('desktop: side panels resize and collapse with the keyboard, and keep their layout after a reload', async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.desktop);
  await openShell(page);
  const views = page.getByRole('region', { name: "Project's views" });
  const splitter = page.getByRole('separator', { name: "Resize Project's views" });
  const start = Number(await splitter.getAttribute('aria-valuenow'));
  const width0 = (await views.boundingBox())?.width ?? 0;
  await splitter.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(splitter).toHaveAttribute('aria-valuenow', String(start + 32));
  expect((await views.boundingBox())?.width).toBeCloseTo(width0 + 32, 0);

  // Pointer drag on the right panel's splitter: moving left grows it.
  const right = page.getByRole('separator', { name: 'Resize Toolbox' });
  const rightStart = Number(await right.getAttribute('aria-valuenow'));
  const box = await right.boundingBox();
  if (!box) throw new Error('no splitter box');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 40, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(right).toHaveAttribute('aria-valuenow', String(rightStart + 40));

  const toggle = page.getByRole('button', { name: 'Toolbox', exact: true });
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(right).toBeHidden();

  await page.reload();
  await waitForMap(page);
  await expect(page.getByRole('separator', { name: "Resize Project's views" })).toHaveAttribute('aria-valuenow', String(start + 32));
  await expect(page.getByRole('button', { name: 'Toolbox', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await noHorizontalOverflow(page);
});

test('narrow: side panels open as sheets one at a time from the menu bar', async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.narrow);
  await openShell(page);
  const viewsToggle = page.getByRole('button', { name: "Project's views" });
  const toolsToggle = page.getByRole('button', { name: 'Toolbox' });
  await expect(page.getByRole('region', { name: "Project's views" })).toBeHidden();

  await viewsToggle.click();
  const views = page.getByRole('region', { name: "Project's views" });
  await expect(views).toBeVisible();
  const box = await views.boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= VIEWPORTS.narrow.width, 'sheet within the viewport').toBe(true);

  await toolsToggle.click();
  await expect(views).toBeHidden();
  await expect(page.getByRole('region', { name: 'Toolbox' })).toBeVisible();
  await expect(toolsToggle).toHaveAttribute('aria-expanded', 'true');

  await page.getByRole('region', { name: 'Toolbox' }).getByRole('button', { name: 'Close' }).focus();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: 'Toolbox' })).toBeHidden();
  await expect(toolsToggle).toBeFocused();

  // The map controls stay reachable and work.
  const zoom = await page.evaluate(() => window.__mapx_map?.getZoom());
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(() => page.evaluate(() => window.__mapx_map?.getZoom())).toBeGreaterThan(zoom ?? 0);
  await noHorizontalOverflow(page);
});
