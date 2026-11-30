// SPDX-License-Identifier: GPL-3.0-or-later
// MapX UI Catalog (/catalog): its contact sheet (#sheet) shows every entry
// in both theme columns, and there is no WCAG 2.x A/AA violation (colour
// contrast included) in light and dark, with the floating components open.
import type { Locator, Page } from '@playwright/test';

import { axeBuilder } from './lib/axe';
import { expect, test } from './lib/test';

type Theme = 'Light' | 'Dark';
const THEMES: readonly Theme[] = ['Light', 'Dark'];

/** Values of color_light / color_dark the checks below expect (web/src/mapx-style/themes). */
const RGB = {
  light: {
    background: 'rgb(255, 255, 255)',
    popover: 'rgb(255, 255, 255)',
    primary: 'rgb(17, 176, 248)',
  },
  dark: { background: 'rgb(66, 66, 66)', popover: 'rgb(66, 66, 66)', primary: 'rgb(17, 176, 248)' },
  /** --mx_ui_message_danger, theme-independent. */
  destructive: 'rgb(241, 118, 66)',
} as const;

const tokens = (theme: Theme) => (theme === 'Light' ? RGB.light : RGB.dark);

interface Violation {
  id: string;
  targets: string[];
}

async function settle(page: Page): Promise<void> {
  // Entry animations fade content in; contrast is measured once they end
  // (spinners run forever: not waited for).
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
  );
}

async function violations(page: Page): Promise<Violation[]> {
  await settle(page);
  const result = await axeBuilder(page).analyze();
  return result.violations.flatMap((v) =>
    v.nodes.map((n) => ({ id: v.id, targets: n.target.map(String) })),
  );
}

const lines = (vs: Violation[]): string[] => vs.map((v) => `${v.id}: ${v.targets.join(' ')}`);

async function axe(page: Page, label: string): Promise<void> {
  expect(lines(await violations(page)), `axe violations (${label})`).toEqual([]);
}

const column = (page: Page, theme: Theme): Locator =>
  page.getByRole('region', { name: `Color ${theme.toLowerCase()}` });

async function openCatalog(page: Page): Promise<void> {
  const response = await page.goto('/catalog#sheet');
  expect(response?.ok(), 'catalog responds with 2xx').toBe(true);
  await expect(page.getByRole('heading', { level: 1, name: 'Contact sheet' })).toBeVisible();
}

/** Switch the page theme with the theme switch (the columns keep their own). */
async function pageTheme(page: Page, name: Theme): Promise<void> {
  const want = name.toLowerCase();
  // The page switch in the catalog side panel (the columns hold control samples of their own).
  const toggle = page
    .getByRole('complementary', { name: 'MapX UI Catalog' })
    .getByRole('button', { name: 'Toggle dark theme' });
  if ((await page.locator('html').getAttribute('data-theme')) !== want) await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', want);
}

const background = (loc: Locator): Promise<string> =>
  loc.evaluate((el) => getComputedStyle(el).backgroundColor);

test('every entry and the same state samples are shown in each theme column', async ({ page }) => {
  await openCatalog(page);
  const inventory: string[][] = [];
  for (const theme of THEMES) {
    const col = column(page, theme);
    await expect(col).toHaveAttribute('data-theme', theme.toLowerCase());
    const entries = await col
      .locator('[data-catalog-entry]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('data-catalog-entry') ?? ''));
    expect(entries.length, `${theme}: entries`).toBeGreaterThan(25);
    const ids = await col
      .locator('[data-state-id]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('data-state-id') ?? ''));
    expect(new Set(ids).size, `${theme}: unique state ids`).toBe(ids.length);
    inventory.push([...entries, ...ids].sort());
  }
  expect(inventory[1], 'both columns show the same samples').toEqual(inventory[0]);
});

test('each column is drawn with its own MapX theme variables', async ({ page }) => {
  await openCatalog(page);
  for (const pageThemeName of THEMES) {
    await pageTheme(page, pageThemeName);
    for (const theme of THEMES) {
      const col = column(page, theme);
      const where = `${theme} column on a ${pageThemeName} page`;
      expect(await background(col), where).toBe(tokens(theme).background);
      // --mx_ui_* must resolve inside the column, not at the root.
      const alias = await col.evaluate((el) => {
        const probe = document.createElement('div');
        probe.style.backgroundColor = 'var(--mx_ui_link)';
        el.append(probe);
        const value = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return value;
      });
      expect(alias, `var(--mx_ui_link), ${where}`).toBe(tokens(theme).primary);
    }
  }
});

test('forced states draw component classes inside the gallery only', async ({ page }) => {
  await openCatalog(page);
  await pageTheme(page, 'Light');
  const col = column(page, 'Light');
  const rest = await background(col.locator('[data-state-id="button/default/rest"]'));
  const hover = await background(col.locator('[data-state-id="button/default/hover"]'));
  expect(hover, 'forced hover differs from rest').not.toBe(rest);
  const focus = col.locator('[data-state-id="input/focus"] input');
  expect(await focus.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid');
  // The same attribute outside [data-gallery] changes nothing.
  const outside = await page.evaluate(() => {
    const b = document.createElement('button');
    b.className = 'bg-primary hover:bg-primary-hover';
    b.dataset.forceState = 'hover';
    document.body.append(b);
    const value = getComputedStyle(b).backgroundColor;
    b.remove();
    return value;
  });
  expect(outside).toBe(RGB.light.primary);
});

test('the switch thumb stays distinct from its track in forced-colors mode', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await openCatalog(page);
  expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true);
  const buttonText = await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.cssText = 'background-color: ButtonText; forced-color-adjust: none';
    document.body.append(probe);
    const value = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return value;
  });
  for (const state of ['off', 'on']) {
    const track = column(page, 'Light').locator(`[data-state-id="switch/${state}"] [role=switch]`);
    const thumb = track.locator('[data-slot=switch-thumb]');
    const [trackBg, thumbBg, border] = await Promise.all([
      background(track),
      background(thumb),
      track.evaluate((el) => getComputedStyle(el).borderTopColor),
    ]);
    expect(thumbBg, `${state}: thumb in a system colour`).toBe(buttonText);
    expect(thumbBg, `${state}: thumb against track`).not.toBe(trackBg);
    expect(border, `${state}: track border`).not.toBe('rgba(0, 0, 0, 0)');
  }
});

test('on a short viewport the dialog fits, its body scrolls, every control stays reachable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 400, height: 240 });
  await openCatalog(page);
  await column(page, 'Light').getByRole('button', { name: 'Open dialog' }).click();
  const dialog = page.getByRole('dialog', { name: 'Share view' });
  await expect(dialog).toBeVisible();
  await settle(page);
  const box = await dialog.boundingBox();
  expect(box !== null && box.y >= 0 && box.y + box.height <= 240, 'dialog fits the viewport').toBe(
    true,
  );
  // Title bar and footer stay put; only the body scrolls.
  const body = dialog.locator('[data-slot="dialog-body"]');
  expect(await body.evaluate((el) => el.scrollHeight > el.clientHeight), 'body overflows').toBe(
    true,
  );
  await body.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(dialog.getByRole('heading', { name: 'Share view' })).toBeInViewport();
  await expect(dialog.getByRole('button', { name: 'Copy link' })).toBeInViewport();
  const controls = [
    dialog.getByRole('heading', { name: 'Share view' }),
    dialog.getByRole('textbox', { name: 'Link' }),
    dialog.getByRole('button', { name: 'Copy link' }),
    dialog.getByRole('button', { name: 'Close' }),
  ];
  for (const control of controls) {
    await control.scrollIntoViewIfNeeded();
    await expect(control).toBeInViewport();
  }
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
});

for (const theme of THEMES) {
  test(`no axe violations with the page in ${theme.toLowerCase()} theme`, async ({
    page,
  }, testInfo) => {
    await openCatalog(page);
    await pageTheme(page, theme);
    await axe(page, `${theme} page`);
    await testInfo.attach(`gallery-${theme.toLowerCase()}.png`, {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
  });
}

/** Nodes an open Radix select hid itself (`data-aria-hidden`), by axe target. */
async function hiddenByRadix(page: Page, v: Violation): Promise<boolean> {
  if (v.id !== 'aria-hidden-focus' || v.targets.length !== 1) return false;
  return page.evaluate(
    (sel) => document.querySelector(sel)?.getAttribute('data-aria-hidden') === 'true',
    v.targets[0] ?? '',
  );
}

for (const theme of THEMES) {
  test(`no axe violations with floating components open, ${theme.toLowerCase()} page and column`, async ({
    page,
  }) => {
    await openCatalog(page);
    await pageTheme(page, theme);
    const col = column(page, theme);

    // Dialog: modal, named, scrim inside the column's theme.
    await col.getByRole('button', { name: 'Open dialog' }).click();
    const dialog = page.getByRole('dialog', { name: 'Share view' });
    await expect(dialog).toBeVisible();
    await axe(page, `${theme}: dialog`);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // Menu, opened from the keyboard.
    await col.getByRole('button', { name: 'Open menu' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await axe(page, `${theme}: menu`);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toBeHidden();

    // Select. An open Radix select hides the rest of the page with
    // aria-hidden (it has no modal={false}) and traps focus: the rule stays on
    // and only the nodes Radix marked data-aria-hidden may report
    // aria-hidden-focus; focus containment is checked after every key.
    await col.getByRole('combobox', { name: 'Basemap' }).click();
    const content = page.locator('[data-slot=select-content]');
    await expect(page.getByRole('listbox')).toBeVisible();
    const found = await violations(page);
    const known = await Promise.all(found.map((v) => hiddenByRadix(page, v)));
    expect(lines(found.filter((_, i) => !known[i])), `axe violations (${theme}: select)`).toEqual(
      [],
    );
    for (const key of ['ArrowDown', 'ArrowUp', 'Tab', 'Shift+Tab', 'End', 'Home']) {
      await page.keyboard.press(key);
      const inside = await content.evaluate((el) => el.contains(document.activeElement));
      expect(inside, `focus stays in the select after ${key}`).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox')).toBeHidden();

    // Popover.
    await col.getByRole('button', { name: 'Open popover' }).click();
    await expect(page.getByRole('dialog', { name: 'Layer details' })).toBeVisible();
    await axe(page, `${theme}: popover`);
    await page.keyboard.press('Escape');

    // Tooltip, on keyboard focus.
    await col.getByRole('button', { name: 'Notifications', exact: true }).focus();
    await expect(page.getByRole('tooltip')).toBeVisible();
    await axe(page, `${theme}: tooltip`);
    await page.keyboard.press('Escape');

    // Toasts: the live ones in the notification region, in the page theme.
    await col.getByRole('button', { name: 'Show toast' }).click();
    await col.getByRole('button', { name: 'Destructive toast' }).click();
    const live = page.getByRole('region', { name: /^Notifications/ }).locator('[data-slot=toast]');
    const saved = live.filter({ hasText: 'View saved' });
    const failed = live.filter({ hasText: 'Upload failed' });
    await expect(saved).toBeVisible();
    await expect(failed).toBeVisible();
    await settle(page);
    expect(await background(saved), 'default toast surface').toBe(tokens(theme).popover);
    expect(await background(failed), 'destructive toast surface').toBe(RGB.destructive);
    await axe(page, `${theme}: toasts`);
  });
}

test('floating content keeps the theme of the column it opens from', async ({ page }) => {
  await openCatalog(page);
  await pageTheme(page, 'Light');
  await column(page, 'Dark').getByRole('button', { name: 'Open menu' }).click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  expect(await background(menu)).toBe(RGB.dark.popover);
});
