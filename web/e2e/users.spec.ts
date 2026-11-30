// SPDX-License-Identifier: GPL-3.0-or-later
// Root user management (docs/auth.md, "Users") against the stack: root
// (the seeded admin@mapx.test, MAPX_ROOT_IDS) finds a fresh account in the
// toolbox window, disables it (its session ends on its own page), enables
// it, then deletes it.
import { randomUUID } from 'node:crypto';

import { axeBuilder } from './lib/axe';
import { mailpitReachable } from './lib/mailpit';
import { signIn } from './lib/signin';
import { appErrors, expect, test } from './lib/test';

test('root disables, enables and deletes an account from the toolbox', async ({
  page,
  browser,
}) => {
  test.skip(!(await mailpitReachable()), 'needs Mailpit (the dev stack)');
  const errors = appErrors(page);
  const someone = `e2e-users-${randomUUID()}@mapx.test`;
  // The account, signed in on its own page.
  const other = await browser.newPage();
  await other.goto('/');
  await signIn(other, someone);

  await page.goto('/');
  await signIn(page, 'admin@mapx.test');
  await page.getByRole('tab', { name: 'Toolbox' }).click();
  await page.getByRole('button', { name: 'Manage users' }).click();
  const win = page.getByRole('dialog', { name: 'Manage users' });
  await win.getByRole('searchbox', { name: 'Search accounts by address' }).fill(someone);
  const row = win.getByRole('row').filter({ has: page.getByRole('rowheader', { name: someone }) });
  await expect(row).toBeVisible();
  expect(
    (await axeBuilder(page).include('[data-slot="users-window"]').analyze()).violations.map(
      (v) => v.id,
    ),
  ).toEqual([]);

  // Disabled: its own page is signed out at the next request.
  await row.getByRole('button', { name: `Disable: ${someone}` }).click();
  await expect(row).toContainText('Disabled');
  await other.reload();
  await expect(other.getByRole('button', { name: 'Login' })).toBeVisible();
  await row.getByRole('button', { name: `Enable: ${someone}` }).click();
  await expect(row).not.toContainText('Disabled');

  // Deleted after its modal confirmation.
  await row.getByRole('button', { name: `Delete: ${someone}` }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Delete this account?' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(win.getByRole('rowheader', { name: someone })).toHaveCount(0);
  await other.close();
  expect(errors).toEqual([]);
});
