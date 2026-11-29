// SPDX-License-Identifier: GPL-3.0-or-later
// Views list order (docs/views.md, "List order"): drag and drop with a real
// pointer, the list menu (right click), Alt + arrows, and axe with the menu
// open, on the fixture views grouped by category.
import type { Locator, Page } from '@playwright/test';

import { waitForMap } from './lib/map';
import { axeBuilder } from './lib/axe';
import { appErrors, expect, test } from './lib/test';

test.skip(
  Boolean(process.env.MAPX_E2E_BASE_URL),
  'needs the e2e dev server (?views=fixture); unset MAPX_E2E_BASE_URL',
);

const list = (page: Page): Locator => page.getByRole('list', { name: "Project's views" });
/** Titles of the view cards of a group, in order. */
const titlesIn = (page: Page, group: string): Promise<string[]> =>
  list(page)
    .locator(`[data-slot="views-item"][data-group="${group}"] [data-slot="view-title"]`)
    .allTextContents();
const groupHeader = (page: Page, name: string): Locator =>
  list(page)
    .locator('[data-slot="views-group"] button')
    .filter({ hasText: new RegExp(`^${name}\\s*\\d+$`) });

test('reorders the views list by drag and drop, the list menu and the keyboard', async ({
  page,
}) => {
  const errors = appErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  await page.goto('/?views=fixture');
  await waitForMap(page);
  // The first group of the fixture state (fixture.ts categoryState).
  const group = 'group-1';
  const before = await titlesIn(page, group);
  expect(before.length).toBeGreaterThanOrEqual(3);

  // Drag the first view below the third, with the mouse.
  const toggle = (title: string) =>
    list(page).locator('[data-nav][aria-pressed]').filter({ hasText: title });
  const from = await toggle(before[0] ?? '').boundingBox();
  const to = await toggle(before[2] ?? '').boundingBox();
  if (!from || !to) throw new Error('rows not drawn');
  await page.mouse.move(from.x + 40, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + from.height / 2 + 20, { steps: 4 });
  await page.mouse.move(to.x + 40, to.y + to.height * 0.9, { steps: 10 });
  await expect(page.locator('[data-slot="views-drop"]')).toBeVisible();
  await page.mouse.up();
  await expect
    .poll(() => titlesIn(page, group))
    .toEqual([before[1], before[2], before[0], ...before.slice(3)]);
  // The drop is not a click: the view stays off.
  await expect(toggle(before[0] ?? '')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText(`${before[0]} moved`, { exact: true })).toBeAttached();

  // Right click: the list menu, axe clean while it is open; move to top.
  await toggle(before[0] ?? '').click({ button: 'right' });
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  const result = await axeBuilder(page).analyze();
  expect(
    result.violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`)),
  ).toEqual([]);
  await menu.getByRole('menuitem', { name: 'Move to top' }).click();
  await expect.poll(() => titlesIn(page, group)).toEqual(before);

  // Keyboard: Alt + Down moves the focused view, focus stays on it.
  await toggle(before[0] ?? '').focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect
    .poll(() => titlesIn(page, group))
    .toEqual([before[1], before[0], ...before.slice(2)]);
  await expect(toggle(before[0] ?? '')).toBeFocused();

  // Shift+F10 opens the menu from the keyboard; undo puts it back.
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Undo last action' }).click();
  await expect.poll(() => titlesIn(page, group)).toEqual(before);

  // A group dropped on another group's header goes into it (nested), with its views.
  const first = await groupHeader(page, 'Biodiversity').boundingBox();
  const second = await groupHeader(page, 'Climate').boundingBox();
  if (!first || !second) throw new Error('groups not drawn');
  await page.mouse.move(first.x + 40, first.y + first.height / 2);
  await page.mouse.down();
  await page.mouse.move(first.x + 40, first.y + 30, { steps: 4 });
  await page.mouse.move(second.x + 40, second.y + second.height * 0.7, { steps: 12 });
  await expect(list(page).locator('[data-slot="views-group"][data-group="group-2"]')).toHaveClass(
    /bg-highlight/,
  );
  await page.mouse.up();
  await expect(list(page).locator('[data-slot="views-group"] button').first()).toHaveText(
    /^Climate/,
  );
  await expect(
    list(page).locator('[data-slot="views-group"][data-group="group-1"]'),
  ).toHaveAttribute('aria-level', '2');
  expect(await titlesIn(page, group)).toEqual(before);
  expect(errors, 'console errors').toEqual([]);
});
