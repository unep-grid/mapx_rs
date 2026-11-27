// SPDX-License-Identifier: GPL-3.0-or-later
// Sign in through the login dialog with the code mailed to Mailpit.
import type { Page } from '@playwright/test';

import { latestMailFor } from './mailpit';
import { expect } from './test';

/** Subject of the login code mail in English (the specs use English). */
export const CODE_SUBJECT = 'Single use password request';

export function codeOf(text: string): string {
  const code = /\b[0-9A-Z]{3}(?:-[0-9A-Z]{3}){4}\b/.exec(text)?.[0];
  if (!code) throw new Error('no XXX-XXX-XXX-XXX-XXX code in the mail');
  return code;
}

/**
 * Signs `email` in from the open page. Fixed dev addresses keep their older
 * mails: only a mail received after the request counts. Each call asks for a
 * code: the API allows three per address in ten minutes.
 */
export async function signIn(page: Page, email: string): Promise<void> {
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Log in' });
  await dialog.getByLabel('Email').fill(email);
  // Mailpit stamps mails in its own clock: a second of slack.
  const since = Date.now() - 1_000;
  await dialog.getByRole('button', { name: 'Send' }).click();
  const mail = await latestMailFor(email, { timeoutMs: 15_000, since, subject: CODE_SUBJECT });
  await dialog.getByLabel('Insert the single usage password').fill(codeOf(mail.text));
  await dialog.getByRole('button', { name: 'Log in' }).click();
  await expect(dialog).toBeHidden();
}
