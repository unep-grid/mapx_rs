// SPDX-License-Identifier: GPL-3.0-or-later
// The app shell (menu bar, side panels, toolbox) over the map, at narrow and
// desktop sizes, in a light and a dark MapX theme. Map styling itself is
// covered by map.spec.ts.
import type { Page } from '@playwright/test';

import { waitForMap } from './lib/map';
import { axeBuilder } from './lib/axe';
import { appErrors, expect, test } from './lib/test';

test.skip(
  Boolean(process.env.MAPX_E2E_BASE_URL),
  'needs the e2e dev server (map hook, asset stand-in); unset MAPX_E2E_BASE_URL',
);

const VIEWPORTS = {
  narrow: { width: 400, height: 800 },
  desktop: { width: 1600, height: 1000 },
} as const;

/** Opens the shell and waits until the map style is in (layers queryable). */
async function openShell(page: Page, path = '/'): Promise<string[]> {
  const errors = appErrors(page);
  await page.emulateMedia({ colorScheme: 'light' });
  const response = await page.goto(path);
  expect(response?.ok(), 'shell responds with 2xx').toBe(true);
  await waitForMap(page);
  return errors;
}

async function axe(page: Page, label: string): Promise<void> {
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running'),
  );
  const result = await axeBuilder(page).analyze();
  const lines = result.violations.flatMap((v) =>
    v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`),
  );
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
  expect(
    { x: box?.x, y: box?.y, width: box?.width, height: box?.height },
    'canvas fills the viewport',
  ).toEqual({ x: 0, y: 0, ...vp });
}

/** Every visible control has a target of at least 24 × 24 CSS px (WCAG 2.5.8). */
async function targetsAtLeast24(page: Page): Promise<void> {
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('button, select, [role="separator"], input')]
      .filter((el) => el.offsetParent !== null && !el.closest('[data-slot="map"]'))
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      // At 1/100 px: rows placed at fractional offsets measure 23.99993 for 24.
      .filter(({ r }) => Math.round(r.width * 100) < 2400 || Math.round(r.height * 100) < 2400)
      .map(
        ({ el, r }) => `${el.getAttribute('aria-label') ?? el.textContent}: ${r.width}x${r.height}`,
      ),
  );
  expect(small, 'targets under 24 px').toEqual([]);
}

async function setDark(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Toggle dark theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
}

const box = async (page: Page, selector: string) => {
  const b = await page.locator(selector).first().boundingBox();
  if (!b) throw new Error(`no box for ${selector}`);
  return {
    x: Math.round(b.x),
    y: Math.round(b.y),
    w: Math.round(b.width),
    h: Math.round(b.height),
  };
};

test('desktop: the regions and metrics of board 05', async ({ page }, testInfo) => {
  await page.setViewportSize(VIEWPORTS.desktop);
  const errors = await openShell(page);
  await mapCanvasVisible(page);
  await noHorizontalOverflow(page);
  const vp = VIEWPORTS.desktop;
  // 1 · side panel: 470 px card at the 15 px corner inset, its 40 px handle on the corner.
  const panel = await box(page, '[data-slot="main-panel"]');
  expect({ x: panel.x, y: panel.y, w: panel.w }, 'side panel').toEqual({ x: 15, y: 15, w: 470 });
  const handle = await box(page, 'button[aria-label="Main panel"]');
  expect(handle, 'panel handle').toEqual({ x: 15, y: 15, w: 40, h: 40 });
  // The open project's title (the stack's default project, or MapX without one), upper case.
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toBeVisible();
  await expect(title).not.toBeEmpty();
  await expect(title).toHaveCSS('text-transform', 'uppercase');
  await expect(page.getByRole('tab', { name: "Project's views" })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  // 2 · map controls: handle at the top right corner, then a 2-column group of 40 px circles.
  const controlsHandle = await box(page, 'button[aria-label="Controls panel"]');
  expect(
    { right: vp.width - (controlsHandle.x + controlsHandle.w), top: controlsHandle.y },
    'controls handle',
  ).toEqual({ right: 15, top: 15 });
  const circles = page
    .getByRole('group', { name: 'Map controls' })
    .locator('[data-slot="map-control"]');
  const xs = new Set<number>();
  for (const c of await circles.all()) {
    const b = await c.boundingBox();
    expect(
      b && Math.round(b.width) === 40 && Math.round(b.height) === 40,
      'control is a 40 px circle',
    ).toBe(true);
    if (b) xs.add(Math.round(b.x));
  }
  expect(xs.size, 'two columns').toBe(2);
  const [left = 0, right = 0] = [...xs].sort((a, b) => a - b);
  expect(right - (left + 40), '5 px between the columns').toBe(5);
  const names = await circles.evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
  expect(names, 'MapX order (board 05)').toEqual([
    'Zoom in',
    'Zoom out',
    'Rotate the map to the left',
    'Rotate the map to the right',
    'Reset the tilt and orientation of the map',
    'Display the app in fullscreen mode',
    'Geocoder',
    'Toggle dark theme',
    'Toggle vegetation cover theme',
    'Toggle water theme',
    'Enable topography',
    'Add an aerial imagery layer',
    'Use globe mode',
    'Map composer',
    'Toggle the vector draw tools',
    'Share',
    'Flag/Report content',
    'MapX documentation',
    'App source code',
    'About',
  ]);
  // 4 · bell at the bottom left; 6 · attribution at the bottom right.
  const bell = await box(page, 'button[aria-label="Notifications"]');
  expect({ x: bell.x, bottom: vp.height - (bell.y + bell.h) }, 'bell').toEqual({
    x: 15,
    bottom: 15,
  });
  const attribution = await box(page, '[data-slot="map-attribution"]');
  expect(attribution.x + attribution.w, 'attribution at the right edge').toBe(vp.width);
  await targetsAtLeast24(page);
  await axe(page, 'desktop light');
  await testInfo.attach('shell-desktop-light.png', {
    body: await page.screenshot(),
    contentType: 'image/png',
  });
  await setDark(page);
  await axe(page, 'desktop dark');
  await testInfo.attach('shell-desktop-dark.png', {
    body: await page.screenshot(),
    contentType: 'image/png',
  });
  expect(errors, 'console errors').toEqual([]);
});

test('narrow: the map first, the side panel as a full sheet from its handle', async ({
  page,
}, testInfo) => {
  await page.setViewportSize(VIEWPORTS.narrow);
  const errors = await openShell(page);
  await mapCanvasVisible(page);
  await expect(page.locator('[data-slot="main-panel"]')).toHaveCount(0);
  await noHorizontalOverflow(page);
  await axe(page, 'narrow, panel closed');
  await testInfo.attach('shell-narrow-map.png', {
    body: await page.screenshot(),
    contentType: 'image/png',
  });
  const handle = page.getByRole('button', { name: 'Main panel' });
  await handle.click();
  await expect(handle).toHaveAttribute('aria-expanded', 'true');
  const sheet = await box(page, '[data-slot="main-panel"]');
  expect({ x: sheet.x, w: sheet.w }, 'full-width sheet').toEqual({
    x: 0,
    w: VIEWPORTS.narrow.width,
  });
  await expect(page.getByRole('separator')).toHaveCount(0);
  await noHorizontalOverflow(page);
  await targetsAtLeast24(page);
  await axe(page, 'narrow, sheet open');
  await testInfo.attach('shell-narrow-sheet.png', {
    body: await page.screenshot(),
    contentType: 'image/png',
  });
  await handle.click();
  await expect(page.locator('[data-slot="main-panel"]')).toHaveCount(0);
  expect(errors, 'console errors').toEqual([]);
});

test('the map position goes into the URL hash and is restored on reload', async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.desktop);
  await openShell(page, '/#map=5/10/20');
  const center = () =>
    page.evaluate(() => {
      const map = window.__mapx_map;
      return map
        ? { zoom: map.getZoom(), lat: map.getCenter().lat, lng: map.getCenter().lng }
        : null;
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
  await page.goto('about:blank');
  // A malformed hash is ignored: the map opens where the default project says (or the default view).
  await page.goto('/#map=99/x/1');
  await waitForMap(page);
  const fallback = await center();
  expect(fallback?.zoom).toBeGreaterThanOrEqual(0);
  expect(fallback?.zoom).toBeLessThan(9);
});

test('desktop: the side panel resizes by keyboard and by clicks, hides by its handle, and keeps all after a reload', async ({
  page,
}) => {
  await page.setViewportSize(VIEWPORTS.desktop);
  await openShell(page);
  const splitter = page.getByRole('separator', { name: /Resize/ });
  await splitter.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(splitter).toHaveAttribute('aria-valuenow', '502');
  // Single-pointer alternative (WCAG 2.5.7): a click on the splitter shows step buttons.
  await splitter.click();
  await page.getByRole('button', { name: /narrower/ }).click();
  await expect(splitter).toHaveAttribute('aria-valuenow', '438');
  expect((await box(page, '[data-slot="main-panel"]')).w).toBe(438);
  await page.getByRole('button', { name: 'Controls panel' }).click();
  await expect(page.getByRole('group', { name: 'Map controls' })).toHaveCount(0);
  await page.reload();
  await waitForMap(page);
  expect((await box(page, '[data-slot="main-panel"]')).w, 'width kept').toBe(438);
  await expect(
    page.getByRole('group', { name: 'Map controls' }),
    'controls stay hidden',
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Main panel' }).click();
  await expect(page.locator('[data-slot="main-panel"]')).toHaveCount(0);
  await page.reload();
  await waitForMap(page);
  await expect(page.locator('[data-slot="main-panel"]'), 'panel stays hidden').toHaveCount(0);
});

for (const lang of ['ru', 'ar'] as const) {
  test(`tab labels fit the narrowest side panel (320 px) in ${lang}`, async ({ page }) => {
    await page.addInitScript((l: string) => {
      localStorage.setItem('mapx.language', l);
      localStorage.setItem(
        'mapx:layout',
        JSON.stringify({ version: 2, panel: { width: 320, open: true }, controls: { open: true } }),
      );
    }, lang);
    await page.setViewportSize(VIEWPORTS.desktop);
    await openShell(page);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    expect((await box(page, '[data-slot="main-panel"]')).w).toBe(320);
    // The label, not the tab: the selected tab's curved joins sit outside its box.
    const clipped = await page.getByRole('tab').evaluateAll((tabs) =>
      tabs
        .filter((tab) => {
          const label = tab.querySelector('[data-slot="tab-label"]');
          if (!label) return true;
          const [t, l] = [tab.getBoundingClientRect(), label.getBoundingClientRect()];
          const outside =
            l.left < t.left - 1 ||
            l.right > t.right + 1 ||
            l.top < t.top - 1 ||
            l.bottom > t.bottom + 1;
          return outside || label.scrollWidth > label.clientWidth + 1;
        })
        .map((el) => el.textContent),
    );
    expect(clipped, 'clipped tab labels').toEqual([]);
  });
}

test('narrow: with the sheet open, Tab and Shift+Tab stay in the sheet', async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.narrow);
  await openShell(page);
  await page.getByRole('button', { name: 'Controls panel' }).click();
  await page.getByRole('button', { name: 'Main panel' }).click();
  const region = page.locator('[data-slot="panel-region"]');
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press(key);
      expect(
        await region.evaluate(
          (el) => el.contains(document.activeElement) || document.activeElement === document.body,
        ),
        `${key} #${i} stays in the sheet`,
      ).toBe(true);
    }
  }
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-slot="main-panel"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Main panel' })).toBeFocused();
});
