// SPDX-License-Identifier: GPL-3.0-or-later
// Mailpit helper: send through Mailpit's own API, read back with the helper.
import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';

import { latestMailFor, mailpitReachable, mailpitUrl } from './lib/mailpit';

test.describe('mailpit helper', () => {
  test.beforeAll(async () => {
    test.skip(
      !(await mailpitReachable()),
      `Mailpit unreachable at ${mailpitUrl()}; npm run stack:up`,
    );
  });

  async function send(to: string, subject: string, text: string): Promise<void> {
    const res = await fetch(new URL('/api/v1/send', mailpitUrl()), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        From: { Email: 'e2e@mapx.test', Name: 'MapX e2e' },
        To: [{ Email: to }],
        Subject: subject,
        Text: text,
      }),
    });
    expect(res.ok, `send: HTTP ${res.status}`).toBe(true);
  }

  test('returns the latest mail for an address', async () => {
    const to = `e2e-${randomUUID()}@mapx.test`;
    const other = `e2e-${randomUUID()}@mapx.test`;
    await send(to, 'first', 'body one');
    await send(other, 'noise', 'not for this address');
    await send(to, 'second', 'code: 123456');

    const mail = await latestMailFor(to);
    expect(mail.subject).toBe('second');
    expect(mail.to).toContain(to);
    expect(mail.from).toBe('e2e@mapx.test');
    expect(mail.text).toContain('123456');
    expect(mail.id).not.toBe('');
  });

  test('waits for a mail that arrives later', async () => {
    const to = `e2e-${randomUUID()}@mapx.test`;
    const pending = latestMailFor(to, { timeoutMs: 5_000 });
    await new Promise((r) => setTimeout(r, 500));
    await send(to, 'late', 'arrived late');
    expect((await pending).subject).toBe('late');
  });

  test('times out when no mail arrives', async () => {
    const to = `e2e-${randomUUID()}@mapx.test`;
    await expect(latestMailFor(to, { timeoutMs: 600 })).rejects.toThrow(/no mail for/);
  });

  test('matches the address exactly', async () => {
    const to = `e2e-${randomUUID()}@mapx.test`;
    await send(`x${to}`, 'lookalike', 'prefixed address');
    await expect(latestMailFor(to, { timeoutMs: 600 })).rejects.toThrow(/no mail for/);
  });
});
