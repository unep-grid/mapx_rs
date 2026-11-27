// SPDX-License-Identifier: GPL-3.0-or-later
// The Catalog tab (docs/search.md) against the stack API and its
// Meilisearch, indexed from the seeded database at API start: search as you
// type, matches marked, a type filter, the metadata of a result and its
// project.
import { axeBuilder } from './lib/axe';
import { appErrors, expect, test } from './lib/test';

test('the catalog finds a public view, marks the match, and opens its metadata and its project', async ({ page }) => {
  const errors = appErrors(page);
  await page.goto('/');
  await page.getByRole('tab', { name: 'Catalog' }).click();
  const box = page.getByRole('searchbox', { name: 'Search views in every public project' });
  await box.fill('Dev public view');
  const results = page.getByRole('list', { name: 'Catalog' });
  const card = results.getByRole('article', { name: 'Dev public view' });
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card.locator('mark').first()).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /views$/ })).toBeVisible();
  // A type with no match empties the list; again, all.
  const raster = page.getByRole('button', { name: /^Raster/ });
  await raster.click();
  await expect(raster).toHaveAttribute('aria-pressed', 'true');
  await expect(card).toHaveCount(0);
  await raster.click();
  await expect(card).toBeVisible();
  expect((await axeBuilder(page).include('[data-slot="catalog"]').analyze()).violations.map((v) => v.id)).toEqual([]);
  // Its metadata, read in its own project.
  await card.getByRole('button', { name: 'Display metadata' }).click();
  const win = page.getByRole('dialog', { name: /Metadata of the view Dev public view/ });
  await expect(win.getByRole('row', { name: /View id MX-DEV-V-PUBLIC/ })).toBeVisible();
  await page.keyboard.press('Escape');
  // Its project.
  await card.getByRole('button', { name: 'Open its project' }).click();
  await expect(page).toHaveURL(/project=MX-DEV-PUBLIC/);
  expect(errors).toEqual([]);
});
