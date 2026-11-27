// SPDX-License-Identifier: GPL-3.0-or-later
// Login by email code against the real API (docs/auth.md): the code is read
// from the mail caught by Mailpit. The dev server sends /api to the stack API
// (MAPX_API_PROXY), so the stack must run an API built from this checkout.
import { randomUUID } from 'node:crypto';

import { axeBuilder } from './lib/axe';
import { latestMailFor, mailpitReachable, mailpitUrl } from './lib/mailpit';
import { appErrors, expect, test } from './lib/test';

const uniq = () => `e2e-${randomUUID()}@mapx.test`;

function codeOf(text: string): string {
  const code = /\b[0-9A-Z]{3}(?:-[0-9A-Z]{3}){4}\b/.exec(text)?.[0];
  if (!code) throw new Error('no XXX-XXX-XXX-XXX-XXX code in the mail');
  return code;
}

test.describe('login by email code', () => {
  test.beforeAll(async () => {
    const up = await mailpitReachable();
    const why = `Mailpit unreachable at ${mailpitUrl()}; npm run stack:up`;
    if (!up && process.env.MAPX_E2E_REQUIRE_MAILPIT === '1') throw new Error(why);
    test.skip(!up, why);
  });

  test('signs in with the mailed code, keeps the session on reload, signs out', async ({ page, context }) => {
    const errors = appErrors(page);
    const email = uniq();
    await page.goto('/');
    const login = page.getByRole('button', { name: 'Login', exact: true });
    await login.click();
    const dialog = page.getByRole('dialog', { name: 'Log in' });
    await expect(dialog).toBeVisible();
    expect((await axeBuilder(page).include('[role="dialog"]').analyze()).violations.map((v) => v.id)).toEqual([]);

    await dialog.getByLabel('Email').fill(email);
    await dialog.getByRole('button', { name: 'Send' }).click();
    const codeField = dialog.getByLabel('Insert the single usage password');
    await expect(codeField).toBeFocused();

    const mail = await latestMailFor(email, { timeoutMs: 15_000 });
    expect(mail.subject).toBe('Single use password request');
    await codeField.fill(codeOf(mail.text));
    await dialog.getByRole('button', { name: 'Log in' }).click();
    await expect(dialog).toBeHidden();

    const user = page.getByRole('button', { name: `User status: ${email}` });
    await expect(user).toBeVisible();
    const cookie = (await context.cookies()).find((c) => c.name === 'mapx_session');
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax' });

    await page.reload();
    await expect(user).toBeVisible();

    await user.click();
    await page.getByRole('dialog', { name: 'User status' }).getByRole('button', { name: 'Log out' }).click();
    await expect(login).toBeVisible();
    await page.reload();
    await expect(login).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('refuses a wrong code and mails in the interface language', async ({ page }) => {
    const errors = appErrors(page);
    const email = uniq();
    await page.goto('/');
    await page.getByRole('combobox', { name: /language/i }).selectOption('fr');
    await page.getByRole('button', { name: "S'identifier", exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Email').fill(email);
    await dialog.getByRole('button', { name: 'Envoyer' }).click();
    const mail = await latestMailFor(email, { timeoutMs: 15_000 });
    expect(mail.subject).toBe('Demande de mot de passe à usage unique');
    const right = codeOf(mail.text);
    // One symbol changed: a full-length code that is not the right one.
    const wrong = right.slice(0, -1) + (right.endsWith('0') ? '1' : '0');
    const field = dialog.getByRole('textbox', { name: 'Entrez le mot de passe à usage unique' });
    await field.fill(wrong);
    await dialog.getByRole('button', { name: 'Identification', exact: true }).click();
    await expect(dialog.getByRole('alert')).not.toBeEmpty();
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    // The 401 of a refused code is an expected network answer, not an app error.
    expect(errors.filter((e) => !e.includes('401'))).toEqual([]);
  });
});
