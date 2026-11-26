// SPDX-License-Identifier: GPL-3.0-or-later
// Views panel (docs/views.md): keyboard-only search, navigation and toggling
// of fixture views, their placeholder layers on the real map, the theme
// switch, 1000 generated views (`?views=1000`), the 400 px sheet, and axe.
// Needs the e2e dev server (`vite --mode e2e`) for the hook window.__mapx_map.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, test } from '@playwright/test';
import type { Map as MaplibreMap } from 'maplibre-gl';

import { themes } from '../src/theme/tokens';

declare global {
  interface Window {
    __mapx_map?: MaplibreMap;
  }
}

test.skip(
  Boolean(process.env.MAPX_E2E_BASE_URL),
  'needs the e2e dev server (map hook, ?views=N fixture); unset MAPX_E2E_BASE_URL',
);

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const DESKTOP = { width: 1440, height: 900 };
const NARROW = { width: 400, height: 800 };
/** Hand-written fixture view "Mangroves" (web/src/views/fixture.ts). */
const MANGROVES = 'MX-FX-004';

async function open(page: Page, path = '/'): Promise<string[]> {
  const errors: string[] = [];
  page.on('console', (msg) => {
    // A missing dev basemap may 404 (the browser logs it); the app logs nothing.
    const basemap404 = msg.text().startsWith('Failed to load resource') && msg.location().url.includes('/basemap/');
    if (msg.type() === 'error' && !basemap404) errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(path);
  await expect(page.locator('[data-map-state="loaded"]')).toBeAttached({ timeout: 20_000 });
  return errors;
}

const tree = (page: Page): Locator => page.getByRole('tree', { name: "Project's views" });
const searchBox = (page: Page): Locator => page.getByRole('searchbox', { name: 'Search views by title' });
const focused = (page: Page): Locator => page.locator(':focus');

/** Layer and source of a view on the map, and the number of its drawn features. */
async function onMap(page: Page, id: string): Promise<{ layer: boolean; source: boolean }> {
  return page.evaluate((viewId) => {
    const map = window.__mapx_map;
    if (!map) throw new Error('no map');
    return { layer: map.getLayer(`mx-view-${viewId}`) !== undefined, source: map.getSource(`mx-view-${viewId}`) !== undefined };
  }, id);
}

async function drawn(page: Page, id: string): Promise<number> {
  return page.evaluate(
    (viewId) =>
      new Promise<number>((resolve) => {
        const map = window.__mapx_map;
        if (!map) throw new Error('no map');
        map.once('idle', () => resolve(map.queryRenderedFeatures({ layers: [`mx-view-${viewId}`] }).length));
        map.triggerRepaint();
      }),
    id,
  );
}

async function axe(page: Page, label: string): Promise<void> {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const result = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const lines = result.violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`));
  expect(lines, `axe violations (${label})`).toEqual([]);
}

async function setTheme(page: Page, name: 'Light' | 'Dark'): Promise<void> {
  await page.getByRole('group', { name: 'Colour theme' }).getByRole('button', { name }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', name.toLowerCase());
}

/** Tab from the page start until the search box has focus. */
async function tabToSearch(page: Page): Promise<void> {
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab');
    if (await searchBox(page).evaluate((el) => el === document.activeElement)) return;
  }
  throw new Error('search box not reached with Tab');
}

test('desktop, keyboard only: search, navigate, toggle a view on and off the map', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  const errors = await open(page);
  await expect(tree(page)).toBeVisible();

  await tabToSearch(page);
  await page.keyboard.type('mangrove');
  await expect(page.getByText('Views shown: 1 of 20')).toHaveAttribute('aria-live', 'polite');

  // Into the list: the group, then its only view.
  await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toHaveAttribute('aria-level', '1');
  await expect(focused(page)).toHaveAccessibleName('Biodiversity 1');
  await page.keyboard.press('ArrowDown');
  const item = page.getByRole('treeitem', { name: 'Mangroves' });
  await expect(item).toBeFocused();
  await expect(item).toHaveAttribute('aria-checked', 'false');
  await expect(item).toHaveAccessibleName('Mangroves Vector');

  await page.keyboard.press('Space');
  await expect(item).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => onMap(page, MANGROVES)).toEqual({ layer: true, source: true });
  expect(await drawn(page, MANGROVES), 'placeholder drawn').toBeGreaterThan(0);

  // Left goes back to the group and folds it; Right unfolds it.
  await page.keyboard.press('ArrowLeft');
  await expect(focused(page)).toHaveAttribute('aria-level', '1');
  await page.keyboard.press('ArrowLeft');
  await expect(focused(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(item).toBeHidden();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(item).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(item).toHaveAttribute('aria-checked', 'false');
  await expect.poll(() => onMap(page, MANGROVES)).toEqual({ layer: false, source: false });

  // No match: empty state, and the count says so.
  await searchBox(page).fill('zzz no such view');
  await expect(page.getByText('No views found')).toBeVisible();
  await expect(page.getByText('Views shown: 0 of 20')).toBeVisible();
  expect(errors, 'console errors').toEqual([]);
});

test('placeholder layers survive the theme switch and take the new chart colours; axe passes in both themes', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  const errors = await open(page);
  const item = page.getByRole('treeitem', { name: 'Mangroves' });
  await item.click();
  await expect(item).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => onMap(page, MANGROVES)).toEqual({ layer: true, source: true });
  const fill = () => page.evaluate((id) => window.__mapx_map?.getPaintProperty(`mx-view-${id}`, 'fill-color'), MANGROVES);
  const light = (await fill()) as `#${string}`;
  const slot = themes.light.chart.indexOf(light);
  expect(slot, 'a light chart colour').toBeGreaterThanOrEqual(0);
  await axe(page, 'light, a view on');

  await setTheme(page, 'Dark');
  await expect.poll(fill).toBe(themes.dark.chart[slot]);
  expect(await onMap(page, MANGROVES)).toEqual({ layer: true, source: true });
  expect(await drawn(page, MANGROVES)).toBeGreaterThan(0);
  await axe(page, 'dark, a view on');
  expect(errors, 'console errors').toEqual([]);
});

test('1000 views: bounded DOM, end of the list, fast filter, a far view toggles', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  const errors = await open(page, '/?views=1000');
  await expect(page.getByText('Views shown: 1000 of 1000')).toBeVisible();
  const items = tree(page).getByRole('treeitem');
  expect(await items.count()).toBeLessThan(80);

  // Scrolling to the end shows the last row, still with a bounded DOM.
  const scroller = page.locator('[data-slot="views-scroll"]');
  expect(await scroller.evaluate((el) => el.scrollHeight > el.clientHeight * 10), 'list scrolls inside the panel').toBe(true);
  await scroller.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await expect(items.last()).toBeInViewport();
  expect(await items.count()).toBeLessThan(80);

  // Keyboard: End reaches the last view; it toggles onto the map.
  await items.first().focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('End');
  const last = focused(page);
  await expect(last).toHaveAttribute('aria-level', '2');
  await expect(last).toBeInViewport();
  const id = (await last.getAttribute('data-view-id')) ?? '';
  await page.keyboard.press('Space');
  await expect(last).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => onMap(page, id)).toEqual({ layer: true, source: true });

  // Back to the top: the focused row stays in the DOM, focus is kept.
  await scroller.evaluate((el) => el.scrollTo({ top: 0 }));
  await expect(page.locator(`[data-view-id="${id}"]`)).toBeFocused();

  // Filtering 1000 views: generous budget, measured in the page.
  const elapsed = await page.evaluate(async () => {
    const input = document.querySelector<HTMLInputElement>('input[type="search"]');
    if (!input) throw new Error('no search box');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    const start = performance.now();
    setter?.call(input, 'forest');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise<void>((resolve) => {
      const check = () => (/of 1000$/.test(document.querySelector('[aria-live="polite"]')?.textContent ?? '') && !/^Views shown: 1000/.test(document.querySelector('[aria-live="polite"]')?.textContent ?? '') ? resolve() : requestAnimationFrame(check));
      check();
    });
    return performance.now() - start;
  });
  expect(elapsed, 'filter time in ms').toBeLessThan(500);
  expect(await items.count()).toBeLessThan(80);
  expect(errors, 'console errors').toEqual([]);
});

test('narrow: the views sheet works with the keyboard and passes axe', async ({ page }) => {
  await page.setViewportSize(NARROW);
  const errors = await open(page);
  const toggle = page.getByRole('button', { name: "Project's views" });
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(tree(page)).toBeVisible();
  await page.keyboard.press('Tab'); // close button
  await page.keyboard.press('Tab');
  await expect(searchBox(page)).toBeFocused();
  await page.keyboard.type('rivers');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const item = page.getByRole('treeitem', { name: 'Rivers and lakes' });
  await expect(item).toBeFocused();
  await page.keyboard.press('Space');
  await expect(item).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => onMap(page, 'MX-FX-015')).toEqual({ layer: true, source: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'horizontal overflow').toBe(0);
  await axe(page, 'narrow, views sheet');
  await page.keyboard.press('Escape');
  await expect(toggle).toBeFocused();
  // Closing the sheet keeps the view on the map.
  expect(await onMap(page, 'MX-FX-015')).toEqual({ layer: true, source: true });
  expect(errors, 'console errors').toEqual([]);
});
