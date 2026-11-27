// SPDX-License-Identifier: GPL-3.0-or-later
// The account (docs/auth.md, "Account") against the stack and Mailpit: a new
// account changes its address with the code mailed to the new one, then
// deletes itself with the address typed again.
import { randomUUID } from 'node:crypto';

import { axeBuilder } from './lib/axe';
import { latestMailFor, mailpitReachable } from './lib/mailpit';
import { codeOf, signIn } from './lib/signin';
import { appErrors, expect, test } from './lib/test';

test('an account changes its address by a mailed code, then deletes itself', async ({ page }) => {
  test.skip(!(await mailpitReachable()), 'needs Mailpit (the dev stack)');
  const errors = appErrors(page);
  const first = `e2e-account-${randomUUID()}@mapx.test`;
  const second = `e2e-account-${randomUUID()}@mapx.test`;
  await page.goto('/');
  await signIn(page, first);
  await page.getByRole('button', { name: new RegExp(`User status: ${first}`) }).click();
  const dialog = page.getByRole('dialog', { name: 'User status' });
  await expect(dialog.getByText('Member of no project yet.')).toBeVisible();
  const axe = await axeBuilder(page).include('[role="dialog"]').analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);

  // A code to the new address, then the address changes.
  const since = Date.now();
  await dialog.getByText('Change the e-mail address').click();
  await dialog.getByLabel('New e-mail address').fill(second);
  await dialog.getByRole('button', { name: 'Send', exact: true }).click();
  const mail = await latestMailFor(second, { since, subject: 'Confirm your new MapX address' });
  await dialog.getByLabel(`Code sent to ${second}`).fill(codeOf(mail.text));
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(dialog.getByText(`Signed in as ${second}`)).toBeVisible();

  // Deleted, the new address typed again: signed out.
  await dialog.getByText('Delete my account').click();
  await dialog.getByLabel(`Type ${second} to confirm`).fill(second);
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Login' })).toBeVisible();
  expect(errors).toEqual([]);
});
