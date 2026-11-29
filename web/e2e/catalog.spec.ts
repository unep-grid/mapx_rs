// SPDX-License-Identifier: GPL-3.0-or-later
// The Catalog tab (docs/search.md) against the stack API and its
// Meilisearch, indexed from the seeded database at API start: search as you
// type, matches marked, filters from a chip of a result and from the
// advanced options, the metadata of a result and its project.
import { axeBuilder } from './lib/axe';
import { appErrors, expect, test } from './lib/test';

test('the catalog finds a public view, marks the match, filters, and opens its metadata and its project', async ({
  page,
}) => {
  const errors = appErrors(page);
  await page.goto('/');
  await page.getByRole('tab', { name: 'Catalog' }).click();
  const box = page.getByRole('searchbox', { name: 'Search public views in all projects ...' });
  await box.fill('Dev public view');
  const results = page.getByRole('list', { name: 'Catalog' });
  const card = results.getByRole('article', { name: 'Dev public view' });
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card.locator('mark').first()).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /views$/ })).toBeVisible();
  // Its type, a click away: filtered by it (the filters say so), again removed.
  const type = card.getByRole('button', { name: 'Vector', exact: true });
  await type.click();
  await expect(type).toHaveAttribute('aria-pressed', 'true');
  const filters = page.getByRole('button', { name: 'Advanced filtering options (1)' });
  await expect(filters).toBeVisible();
  // The advanced options: the type picked, with its count; a year range.
  await filters.click();
  const panel = page.getByRole('region', { name: 'Advanced filtering options' });
  await panel.locator('summary', { hasText: 'View type' }).click();
  await expect(panel.getByRole('checkbox', { name: /Vector/ })).toBeChecked();
  await expect(panel.getByRole('slider', { name: 'Start year' })).toBeVisible();
  const axe = await axeBuilder(page).include('[data-slot="catalog"]').analyze();
  expect(
    axe.violations.flatMap((v) =>
      v.nodes.map((n) => `${v.id}: ${n.target.join(' ')} ${n.failureSummary ?? ''}`),
    ),
  ).toEqual([]);
  await type.click();
  await expect(type).toHaveAttribute('aria-pressed', 'false');
  await expect(card).toBeVisible();
  // Its metadata, read in its own project.
  await card.getByRole('button', { name: 'Metadata' }).click();
  const win = page.getByRole('dialog', { name: /Metadata of the view Dev public view/ });
  await expect(win.getByRole('row', { name: /View id MX-DEV-V-PUBLIC/ })).toBeVisible();
  await page.keyboard.press('Escape');
  // Activated: on the map, in the list of the open project (a temporary view
  // when it is not one of the project's).
  const activate = card.getByRole('button', { name: 'Activate this view' });
  await activate.click();
  await expect(activate).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('tab', { name: "Project's views" }).click();
  const list = page.getByRole('list', { name: "Project's views" });
  await expect(
    list.locator('[data-nav][aria-pressed="true"]').filter({ hasText: 'Dev public view' }),
  ).toBeVisible();
  await page.getByRole('tab', { name: 'Catalog' }).click();
  // Its project.
  await card.getByRole('button', { name: 'Open its project' }).click();
  await expect(page).toHaveURL(/project=MX-DEV-PUBLIC/);
  expect(errors).toEqual([]);
});
