// SPDX-License-Identifier: GPL-3.0-or-later
// Project browser (docs/projects.md) against the stack API: open the list,
// open another project (URL and header follow), back to the previous one,
// and axe on the open dialog. Works with any visible projects (the seeded
// dev projects, or the imported dump).
import { axeBuilder } from './lib/axe';
import { appErrors, expect, test } from './lib/test';

test('opens another project from the list; the URL and the header follow, back returns', async ({ page }) => {
  const errors = appErrors(page);
  await page.goto('/');
  const heading = page.getByRole('heading', { level: 1 });
  await page.getByRole('button', { name: 'List of projects' }).click();
  const dialog = page.getByRole('dialog', { name: 'List of projects' });
  const list = dialog.getByRole('list', { name: 'List of projects' });
  await expect(list.or(dialog.getByText('No project matches these filters.'))).toBeVisible();
  const rows = list.getByRole('listitem');
  const count = await rows.count();
  test.skip(count < 2, 'needs two visible projects (npm run stack:seed)');
  await expect(dialog.getByText(`Showing ${count} of ${count} projects`)).toBeVisible();
  expect(await axeBuilder(page).include('[role="dialog"]').analyze().then((r) => r.violations.map((v) => v.id))).toEqual([]);

  const before = new URL(page.url()).searchParams.get('project');
  const target = rows.filter({ hasNot: page.locator('[aria-current="true"]') }).first();
  const id = await target.getAttribute('data-project-id');
  const title = (await target.locator('[data-slot="project-title"]').textContent()) ?? '';
  await target.getByRole('button').first().click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`[?&]project=${id}`));
  await expect(heading).toHaveText(new RegExp(title.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));

  if (before) {
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`[?&]project=${before}`));
  }
  expect(errors).toEqual([]);
});
