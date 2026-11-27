// SPDX-License-Identifier: GPL-3.0-or-later
// Project browser (docs/projects.md) against the stack API, on the seeded
// dev projects (npm run stack:seed; the gate runs it): open the list, switch
// from MX-DEV-PUBLIC to MX-DEV-OPEN, back and forward, and axe on the dialog.
import { axeBuilder } from './lib/axe';
import { appErrors, expect, test } from './lib/test';

const PUBLIC = { id: 'MX-DEV-PUBLIC', title: 'Dev public project' };
const OPEN = { id: 'MX-DEV-OPEN', title: 'Dev open project' };

test('switches project from the list; URL and header follow back and forward', async ({ page }) => {
  const errors = appErrors(page);
  await page.goto(`/?project=${PUBLIC.id}`);
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveText(PUBLIC.title);

  await page.getByRole('button', { name: 'List of projects' }).click();
  const dialog = page.getByRole('dialog', { name: 'List of projects' });
  await dialog.getByRole('searchbox', { name: 'Search projects' }).fill('dev');
  const row = dialog.locator(`[data-project-id="${OPEN.id}"]`);
  await expect(row).toBeVisible();
  await expect(dialog.locator(`[data-project-id="${PUBLIC.id}"]`).getByRole('button', { name: PUBLIC.title })).toHaveAttribute('aria-current', 'true');
  expect(await axeBuilder(page).include('[role="dialog"]').analyze().then((r) => r.violations.map((v) => v.id))).toEqual([]);

  await row.getByRole('button', { name: OPEN.title }).click();
  await expect(dialog).toBeHidden();
  await expect(heading).toHaveText(OPEN.title);
  await expect(page).toHaveURL(new RegExp(`[?&]project=${OPEN.id}`));

  await page.goBack();
  await expect(heading).toHaveText(PUBLIC.title);
  await expect(page).toHaveURL(new RegExp(`[?&]project=${PUBLIC.id}`));
  await page.goForward();
  await expect(heading).toHaveText(OPEN.title);
  await expect(page).toHaveURL(new RegExp(`[?&]project=${OPEN.id}`));
  expect(errors).toEqual([]);
});
