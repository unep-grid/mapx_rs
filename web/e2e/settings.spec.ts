// SPDX-License-Identifier: GPL-3.0-or-later
// Project settings and members (docs/projects.md) against the stack API: the
// seeded admin e2e-admin@ edits MX-DEV-SETTINGS (npm run stack:seed resets
// its title and access): a taken title is refused under its field, a new
// description is saved and read back, the header follows a French title.
import { randomUUID } from 'node:crypto';

import { axeBuilder } from './lib/axe';
import { latestMailFor, mailpitReachable, mailpitUrl } from './lib/mailpit';
import { CODE_SUBJECT, codeOf, signIn } from './lib/signin';
import { appErrors, expect, test } from './lib/test';

const ADMIN = 'e2e-admin@mapx.test';
const PROJECT = 'MX-DEV-SETTINGS';

// One code per address at a time: the specs sign the same admin in, one after the other.
test.describe.configure({ mode: 'serial' });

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
  expect(
    (await axeBuilder(page).include('[role="dialog"]').analyze()).violations.map((v) => v.id),
  ).toEqual([]);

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

test('an admin adds a member, changes the roles, and the member is mailed', async ({ page }) => {
  const errors = appErrors(page);
  const VISITOR = 'visitor@mapx.test';
  await page.goto('/');
  await signIn(page, ADMIN);
  await page.goto(`/?project=${PROJECT}`);
  await page.getByRole('tab', { name: 'Toolbox' }).click();
  await page
    .getByRole('region', { name: 'Projects' })
    .getByRole('button', { name: 'Define roles' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Project Roles Matrix' });
  await expect(dialog.getByRole('checkbox', { name: `Admin: ${ADMIN}` })).toBeChecked();
  expect(
    (await axeBuilder(page).include('[role="dialog"]').analyze()).violations.map((v) => v.id),
  ).toEqual([]);

  await dialog.getByLabel('Add an existing account by its address').fill(VISITOR);
  await dialog.getByRole('button', { name: 'Add' }).click();
  const publisher = dialog.getByRole('checkbox', { name: `Publisher: ${VISITOR}` });
  await expect(dialog.getByRole('checkbox', { name: `Member: ${VISITOR}` })).toBeChecked();
  const since = Date.now() - 1_000;
  await publisher.click();
  await dialog.getByRole('button', { name: 'Save changes (1)' }).click();
  await expect(dialog.getByRole('button', { name: 'Save changes (0)' })).toBeDisabled();
  const mail = await latestMailFor(VISITOR, {
    timeoutMs: 15_000,
    since,
    subject: 'Roles updated in project Dev settings project',
  });
  expect(mail.subject).toBe('Roles updated in project Dev settings project');
  expect(mail.text).toContain('Publisher');

  // Out again: the seed state.
  await dialog.getByRole('checkbox', { name: `Member: ${VISITOR}` }).click();
  await dialog.getByRole('button', { name: 'Save changes (1)' }).click();
  await expect(dialog.getByRole('checkbox', { name: `Member: ${VISITOR}` })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('an invited address signs in from the mailed link and joins', async ({ page, browser }) => {
  const errors = appErrors(page);
  const guest = `e2e-${randomUUID()}@mapx.test`;
  await page.goto('/');
  await signIn(page, ADMIN);
  await page.goto(`/?project=${PROJECT}`);
  await page.getByRole('tab', { name: 'Toolbox' }).click();
  await page
    .getByRole('region', { name: 'Projects' })
    .getByRole('button', { name: 'Invite a new member' })
    .click();
  const invite = page.getByRole('dialog', { name: 'Invite a new member' });
  await invite.getByLabel('Email').fill(guest);
  await invite.getByRole('button', { name: 'Invite' }).click();
  await expect(invite.getByRole('status')).toHaveText(`Invitation sent to ${guest}`);
  const mail = await latestMailFor(guest, { timeoutMs: 15_000 });
  expect(mail.subject).toBe('Invitation to join the project Dev settings project');
  const link = /href="([^"]+)"/.exec(mail.html)?.[1]?.replaceAll('&amp;', '&');
  if (!link) throw new Error('no link in the invitation');
  const url = new URL(link);

  // The invitee, in their own browser.
  const other = await browser.newContext();
  const visitor = await other.newPage();
  await visitor.goto(`${url.pathname}${url.search}`);
  const gate = visitor.getByRole('dialog', { name: 'Invitation' });
  await expect(gate).toContainText(
    `You are invited to join the project Dev settings project as ${guest}`,
  );
  await gate.getByRole('button', { name: 'Login' }).click();
  const login = visitor.getByRole('dialog', { name: 'Log in' });
  await expect(login.getByLabel('Email')).toHaveValue(guest);
  const since = Date.now() - 1_000;
  await login.getByRole('button', { name: 'Send' }).click();
  const code = await latestMailFor(guest, { timeoutMs: 15_000, since, subject: CODE_SUBJECT });
  await login.getByLabel('Insert the single usage password').fill(codeOf(code.text));
  await login.getByRole('button', { name: 'Log in' }).click();
  await gate
    .getByRole('button', { name: 'Accept invitation to the project Dev settings project' })
    .click();
  await expect(gate).toBeHidden();
  await expect(visitor.getByRole('heading', { level: 1 })).toHaveText('Dev settings project');
  await expect(
    visitor.getByRole('button', { name: new RegExp(`User status: ${guest}`) }),
  ).toContainText('Member');
  expect(visitor.url()).not.toContain('invitation=');
  await other.close();
  expect(errors).toEqual([]);
});

test('a project creator adds a project and lands in it as its admin', async ({ page }) => {
  const errors = appErrors(page);
  const name = `e2e ${randomUUID().slice(0, 8)}`;
  await page.goto('/');
  await signIn(page, ADMIN);
  await page.getByRole('tab', { name: 'Toolbox' }).click();
  await page
    .getByRole('region', { name: 'Projects' })
    .getByRole('button', { name: 'Add a new project' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Create new project' });
  await dialog.getByLabel('Project name (english)').fill('Dev public project');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Name not available');
  await dialog.getByLabel('Project name (english)').fill(name);
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name, { ignoreCase: true });
  await expect(page).toHaveURL(/[?&]project=MX-[A-Z0-9]{3}(-[A-Z0-9]{3}){4}/);
  await expect(
    page.getByRole('button', { name: new RegExp(`User status: ${ADMIN}`) }),
  ).toContainText('Administrator');
  // The 409 of the taken name is an expected answer, not an app error.
  expect(errors.filter((e) => !e.includes('409'))).toEqual([]);
});

test('a project creator restores and archives a project, then deletes an archived one, from the list', async ({
  page,
}) => {
  const errors = appErrors(page);
  await page.goto('/');
  await signIn(page, ADMIN);
  await page.getByRole('button', { name: 'List of projects' }).click();
  const list = page.getByRole('dialog', { name: 'List of projects' });
  const actions = (title: string) =>
    list.getByRole('button', { name: `Project actions: ${title}` });
  const archived = list
    .locator('[data-project-id="MX-DEV-ARCHIVED"]')
    .getByRole('img', { name: 'Archived project' });
  // Restore, then archive again: the mark follows. Each change reloads the
  // list (archived rows sort last): the next menu opens once it is in.
  const change = async (item: string) => {
    await actions('Dev archived project').click();
    const reloaded = page.waitForResponse(
      (r) => new URL(r.url()).pathname === '/api/projects' && r.request().method() === 'GET',
    );
    await page.getByRole('menuitem', { name: item }).click();
    await reloaded;
    // The closed menu lingers until then: never click an item of it.
    await expect(page.getByRole('menu')).toHaveCount(0);
  };
  await change('Unarchive project');
  await expect(archived).toHaveCount(0);
  await change('Archive project');
  await expect(archived).toBeVisible();
  // Deletion, from the same menu.
  await actions('Dev archived project').click();
  await page.getByRole('menuitem', { name: 'Delete project' }).click();
  const dialog = page.getByRole('dialog', { name: 'Project deletion' });
  await expect(dialog.getByText('Views to delete (1)')).toBeVisible();
  expect(
    (await axeBuilder(page).include('[role="dialog"]').analyze()).violations.map((v) => v.id),
  ).toEqual([]);
  await dialog.getByLabel(/Write the project name you want to delete/).fill('Dev archived project');
  await dialog.getByRole('button', { name: 'Delete project' }).click();
  await expect(dialog).toBeHidden();
  await expect(list.locator('[data-project-id="MX-DEV-ARCHIVED"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});
