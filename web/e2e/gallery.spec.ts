// SPDX-License-Identifier: GPL-3.0-or-later
// Component gallery (/gallery): every section in both theme columns, and no
// WCAG 2.x A/AA violation (colour contrast included) in light and dark,
// with the floating components open.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, test } from '@playwright/test';

const SECTIONS = [
  'Button',
  'Icon button',
  'Input',
  'Select',
  'Checkbox',
  'Switch',
  'Slider',
  'Tabs',
  'Badge',
  'Dialog',
  'Popover',
  'Tooltip',
  'Menu',
  'Toast',
  'Panel',
];

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function axe(page: Page, label: string, disabledRules: string[] = []): Promise<void> {
  // Entry animations fade content in; contrast is measured once they end.
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).disableRules(disabledRules).analyze();
  const lines = violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`));
  expect(lines, `axe violations (${label})`).toEqual([]);
}

const column = (page: Page, theme: 'Light' | 'Dark'): Locator =>
  page.getByRole('region', { name: `${theme} theme` });

async function openGallery(page: Page): Promise<void> {
  const response = await page.goto('/gallery');
  expect(response?.ok(), 'gallery responds with 2xx').toBe(true);
  await expect(page.getByRole('heading', { level: 1, name: 'Component gallery' })).toBeVisible();
}

/** Switch the page theme with the theme switch (the columns keep their own). */
async function pageTheme(page: Page, name: 'Light' | 'Dark'): Promise<void> {
  await page.getByRole('group', { name: 'Colour theme' }).getByRole('button', { name }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', name.toLowerCase());
}

test('every component section is shown in the light and the dark column', async ({ page }) => {
  await openGallery(page);
  for (const theme of ['Light', 'Dark'] as const) {
    const col = column(page, theme);
    await expect(col).toHaveAttribute('data-theme', theme.toLowerCase());
    for (const name of SECTIONS) {
      await expect(col.getByRole('heading', { level: 3, name, exact: true }), `${theme}: ${name}`).toBeVisible();
    }
  }
});

test('the dark column is drawn with dark tokens inside a light page', async ({ page }) => {
  await openGallery(page);
  await pageTheme(page, 'Light');
  const bg = (theme: 'Light' | 'Dark') => column(page, theme).evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await bg('Light')).toBe('rgb(255, 255, 255)');
  expect(await bg('Dark')).toBe('rgb(43, 43, 43)');
});

test('forced states draw hover and focus from the component classes at rest', async ({ page }) => {
  await openGallery(page);
  const col = column(page, 'Light');
  const hover = col.locator('[data-slot=button][data-force-state=hover]').first();
  expect(await hover.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(9, 94, 148)');
  const focus = col.locator('[data-slot=input][data-force-state=focus-visible]');
  expect(await focus.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid');
});

for (const theme of ['Light', 'Dark'] as const) {
  test(`no axe violations with the page in ${theme.toLowerCase()} theme`, async ({ page }, testInfo) => {
    await openGallery(page);
    await pageTheme(page, theme);
    await axe(page, `${theme} page`);
    await testInfo.attach(`gallery-${theme.toLowerCase()}.png`, {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
  });
}

for (const theme of ['Light', 'Dark'] as const) {
  test(`no axe violations with floating components open in the ${theme.toLowerCase()} column`, async ({ page }) => {
    await openGallery(page);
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

    // Select.
    await col.getByRole('combobox', { name: 'Basemap' }).click();
    const listbox = page.getByRole('listbox');
    await expect(listbox).toBeVisible();
    // An open Radix select hides the rest of the page with aria-hidden and
    // traps focus (no modal={false} option). aria-hidden-focus flags the
    // hidden controls; they are unreachable while it is open, checked here.
    await axe(page, `${theme}: select`, ['aria-hidden-focus']);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    const content = page.locator('[data-slot=select-content]');
    expect(await content.evaluate((el) => el.contains(document.activeElement)), 'focus stays in the select').toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox')).toBeHidden();

    // Popover.
    await col.getByRole('button', { name: 'Open popover' }).click();
    await expect(page.getByRole('dialog', { name: 'Layer details' })).toBeVisible();
    await axe(page, `${theme}: popover`);
    await page.keyboard.press('Escape');

    // Tooltip, on keyboard focus.
    await col.getByRole('button', { name: 'Notifications' }).focus();
    await expect(page.getByRole('tooltip')).toBeVisible();
    await axe(page, `${theme}: tooltip`);
    await page.keyboard.press('Escape');

    // Toasts (rendered in the page theme).
    await col.getByRole('button', { name: 'Show toast' }).click();
    await col.getByRole('button', { name: 'Destructive toast' }).click();
    await expect(page.getByText('Upload failed', { exact: true }).last()).toBeVisible();
    await axe(page, `${theme}: toasts`);
  });
}

test('floating content keeps the theme of the column it opens from', async ({ page }) => {
  await openGallery(page);
  await pageTheme(page, 'Light');
  await column(page, 'Dark').getByRole('button', { name: 'Open menu' }).click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  expect(await menu.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(56, 56, 56)');
});
