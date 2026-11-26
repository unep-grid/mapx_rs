// SPDX-License-Identifier: GPL-3.0-or-later
// Views panel (docs/views.md): keyboard-only search, navigation and toggling
// of fixture views, their placeholder layers on the real map, the theme
// switch, 1000 generated views (`?views=1000`), the 400 px sheet, and axe.
// Needs the e2e dev server (`vite --mode e2e`) for the hook window.__mapx_map.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, test } from '@playwright/test';
import type { Map as MaplibreMap } from 'maplibre-gl';

import { themes } from '../src/theme/tokens';
import { generateViews } from '../src/views/fixture';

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
    return { layer: map.getLayer(`mx-view-fill:${viewId}`) !== undefined, source: map.getSource(`mx-view-src:${viewId}`) !== undefined };
  }, id);
}

async function drawn(page: Page, id: string): Promise<number> {
  return page.evaluate(
    (viewId) =>
      new Promise<number>((resolve) => {
        const map = window.__mapx_map;
        if (!map) throw new Error('no map');
        map.once('idle', () => resolve(map.queryRenderedFeatures({ layers: [`mx-view-fill:${viewId}`] }).length));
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
  await expect(page.getByText('Views shown: 1 of 21')).toHaveAttribute('aria-live', 'polite');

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
  await expect(page.getByText('Views shown: 0 of 21')).toBeVisible();
  expect(errors, 'console errors').toEqual([]);
});

test('placeholder layers survive the theme switch and take the new chart colours; axe passes in both themes', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  const errors = await open(page);
  const item = page.getByRole('treeitem', { name: 'Mangroves' });
  await item.click();
  await expect(item).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => onMap(page, MANGROVES)).toEqual({ layer: true, source: true });
  const fill = () => page.evaluate((id) => window.__mapx_map?.getPaintProperty(`mx-view-fill:${id}`, 'fill-color'), MANGROVES);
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

/** What the panel must show for `?views=1000`, derived from the generator. */
function expected1000() {
  const views = generateViews(1000);
  const title = (v: (typeof views)[number]) => (v.data.title as { en: string }).en;
  const category = (v: (typeof views)[number]) => (v.data.collections as string[])[0] ?? '';
  const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
  // Views without a collection form the last group ("Other views").
  const others = views.filter((v) => category(v) === '').sort((a, b) => collator.compare(title(a), title(b)));
  return {
    last: others.at(-1)?.id ?? '',
    lastGroupSize: others.length,
    groups: new Set(views.map(category)).size,
    forest: views.filter((v) => title(v).toLowerCase().includes('forest')).length,
  };
}

test('1000 views: bounded DOM, smooth scrolling, the exact last view, fast filter, focus kept far away', async ({ page }) => {
  const want = expected1000();
  expect(want.lastGroupSize).toBeGreaterThan(1);
  expect(want.forest).toBeGreaterThan(0);
  await page.setViewportSize(DESKTOP);
  const errors = await open(page, '/?views=1000');
  await expect(page.getByText('Views shown: 1000 of 1000')).toBeVisible();
  const items = tree(page).getByRole('treeitem');
  expect(await items.count()).toBeLessThan(80);
  const scroller = page.locator('[data-slot="views-scroll"]');
  expect(await scroller.evaluate((el) => el.scrollHeight > el.clientHeight * 10), 'list scrolls inside the panel').toBe(true);

  // Smoothness: scroll the whole list one step per frame and time the frames.
  const frames = await scroller.evaluate(
    (el) =>
      new Promise<number[]>((resolve) => {
        const times: number[] = [];
        let last = performance.now();
        const step = () => {
          const now = performance.now();
          times.push(now - last);
          last = now;
          if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1 || times.length > 400) resolve(times.slice(1));
          else {
            el.scrollTop += 120;
            requestAnimationFrame(step);
          }
        };
        requestAnimationFrame(step);
      }),
  );
  const sorted = [...frames].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  test.info().annotations.push({ type: 'frames', description: `${frames.length} frames, median ${median.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms` });
  // Generous: headless Chromium with a software GL map behind the list.
  expect({ frames: frames.length > 50, median: median < 50, p95: p95 < 120 }, `frame times median ${median.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms`).toEqual({ frames: true, median: true, p95: true });
  expect(await items.count()).toBeLessThan(80);

  // At the end: the last view of the last group is drawn.
  const lastRow = page.locator(`[data-view-id="${want.last}"]`);
  await expect(lastRow).toBeInViewport();

  // Keyboard: End reaches exactly that view, with its exact position.
  await scroller.evaluate((el) => el.scrollTo({ top: 0 }));
  await items.first().focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('End');
  await expect(lastRow).toBeFocused();
  await expect(lastRow).toHaveAttribute('aria-level', '2');
  await expect(lastRow).toHaveAttribute('aria-posinset', String(want.lastGroupSize));
  await expect(lastRow).toHaveAttribute('aria-setsize', String(want.lastGroupSize));
  const lastHeader = tree(page).getByRole('treeitem', { name: `Other views ${want.lastGroupSize}` });
  await expect(lastHeader).toHaveAttribute('aria-posinset', String(want.groups));
  await expect(lastHeader).toHaveAttribute('aria-setsize', String(want.groups));
  await expect(lastRow).toBeInViewport();
  await page.keyboard.press('Space');
  await expect(lastRow).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => onMap(page, want.last)).toEqual({ layer: true, source: true });

  // Back to the top: once the first rows show again, the far row is still
  // in the DOM, out of view, and keeps focus.
  await scroller.evaluate((el) => el.scrollTo({ top: 0 }));
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(0);
  await expect(tree(page).getByRole('treeitem').first()).toBeInViewport();
  await expect(lastRow).toBeAttached();
  await expect(lastRow).not.toBeInViewport();
  await expect(lastRow).toBeFocused();

  // Filtering 1000 views: the exact count, within a generous budget.
  const elapsed = await page.evaluate(async (count) => {
    const input = document.querySelector<HTMLInputElement>('input[type="search"]');
    const live = document.querySelector('[aria-live="polite"]');
    if (!input || !live) throw new Error('no search box or count');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    const start = performance.now();
    setter?.call(input, 'forest');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const done = `Views shown: ${count} of 1000`;
    await new Promise<void>((resolve) => {
      const check = () => (live.textContent === done ? resolve() : requestAnimationFrame(check));
      check();
    });
    return performance.now() - start;
  }, want.forest);
  expect(elapsed, 'filter time in ms').toBeLessThan(500);
  await expect(page.getByText(`Views shown: ${want.forest} of 1000`)).toBeVisible();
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
