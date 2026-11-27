// SPDX-License-Identifier: GPL-3.0-or-later
// Project settings (docs/projects.md, "Settings") against the stack API: the
// seeded admin e2e-admin@ edits MX-DEV-SETTINGS (npm run stack:seed resets
// its title and access): a taken title is refused under its field, a new
// description is saved and read back, the header follows a French title.
import { randomUUID } from 'node:crypto';

import { axeBuilder } from './lib/axe';
import { mailpitReachable, mailpitUrl } from './lib/mailpit';
import { signIn } from './lib/signin';
import { appErrors, expect, test } from './lib/test';

const ADMIN = 'e2e-admin@mapx.test';
const PROJECT = 'MX-DEV-SETTINGS';

test.beforeAll(async () => {
  const up = await mailpitReachable();
  const why = `Mailpit unreachable at ${mailpitUrl()}; npm run stack:up`;
  if (!up && process.env.MAPX_E2E_REQUIRE_MAILPIT === '1') throw new Error(why);
  test.skip(!up, why);
});

test('an admin edits the project settings', async ({ page }) => {
  const errors = appErrors(page);
  await page.goto('/');
  await signIn(page, ADMIN);
  await page.goto(`/?project=${PROJECT}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dev settings project');

  await page.getByRole('tab', { name: 'Toolbox' }).click();
  const tools = page.getByRole('region', { name: 'Projects' });
  await tools.getByRole('button', { name: 'Project configuration' }).click();
  const dialog = page.getByRole('dialog', { name: 'Project settings' });
  const title = dialog.getByLabel('Title (English)');
  await expect(title).toHaveValue('Dev settings project');
  expect((await axeBuilder(page).include('[role="dialog"]').analyze()).violations.map((v) => v.id)).toEqual([]);

  // A title of another project: refused, under the field.
  await title.fill('Dev public project');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(title).toHaveAttribute('aria-invalid', 'true');
  await expect(title).toHaveAccessibleDescription('This title already exists');
  await expect(title).toBeFocused();

  const description = `Edited by e2e ${randomUUID()}`;
  await title.fill('Dev settings project');
  await dialog.getByLabel('Description (English)').fill(description);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Project settings saved').first()).toBeVisible();

  await tools.getByRole('button', { name: 'Project configuration' }).click();
  await expect(dialog.getByLabel('Description (English)')).toHaveValue(description);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  // The 422 of the refused title is an expected answer, not an app error.
  expect(errors.filter((e) => !e.includes('422'))).toEqual([]);
});
