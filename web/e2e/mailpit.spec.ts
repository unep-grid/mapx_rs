// SPDX-License-Identifier: GPL-3.0-or-later
// Mailpit helper: against the stack's Mailpit (send through its own API, read
// back with the helper) and against a local fake for paging, deadlines and
// error handling.
import { randomUUID } from 'node:crypto';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { expect, test } from '@playwright/test';

import { latestMailFor, mailpitReachable, mailpitUrl } from './lib/mailpit';

interface Recipients {
  to?: string[];
  cc?: string[];
  bcc?: string[];
}

const uniq = () => `e2e-${randomUUID()}@mapx.test`;

test.describe('mailpit helper against Mailpit', () => {
  test.beforeAll(async () => {
    // Connection failures skip a standalone run; the gate sets
    // MAPX_E2E_REQUIRE_MAILPIT=1 so they fail. HTTP errors always fail.
    const up = await mailpitReachable();
    const why = `Mailpit unreachable at ${mailpitUrl()}; npm run stack:up`;
    if (!up && process.env.MAPX_E2E_REQUIRE_MAILPIT === '1') throw new Error(why);
    test.skip(!up, why);
  });

  async function send(rcpt: Recipients, subject: string, text: string): Promise<void> {
    const res = await fetch(new URL('/api/v1/send', mailpitUrl()), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        From: { Email: 'e2e@mapx.test', Name: 'MapX e2e' },
        To: (rcpt.to ?? []).map((Email) => ({ Email })),
        Cc: (rcpt.cc ?? []).map((Email) => ({ Email })),
        Bcc: rcpt.bcc ?? [],
        Subject: subject,
        Text: text,
      }),
    });
    expect(res.ok, `send: HTTP ${res.status}`).toBe(true);
  }

  test('returns the latest mail for an address', async () => {
    const to = uniq();
    await send({ to: [to] }, 'first', 'body one');
    await send({ to: [uniq()] }, 'noise', 'not for this address');
    await send({ to: [to] }, 'second', 'code: 123456');

    const mail = await latestMailFor(to);
    expect(mail.subject).toBe('second');
    expect(mail.to).toContain(to);
    expect(mail.from).toBe('e2e@mapx.test');
    expect(mail.text).toContain('123456');
    expect(mail.id).not.toBe('');
  });

  test('finds mails sent by Cc or Bcc only', async () => {
    const cc = uniq();
    const bcc = uniq();
    await send({ to: [uniq()], cc: [cc] }, 'copied', 'cc');
    await send({ to: [uniq()], bcc: [bcc] }, 'blind', 'bcc');
    const copied = await latestMailFor(cc);
    expect(copied.subject).toBe('copied');
    expect(copied.cc).toContain(cc);
    const blind = await latestMailFor(bcc);
    expect(blind.subject).toBe('blind');
    expect(blind.bcc).toContain(bcc);
  });

  test('waits for a mail that arrives later', async () => {
    const to = uniq();
    const pending = latestMailFor(to, { timeoutMs: 5_000 });
    await new Promise((r) => setTimeout(r, 500));
    await send({ to: [to] }, 'late', 'arrived late');
    expect((await pending).subject).toBe('late');
  });

  test('times out when no mail arrives', async () => {
    await expect(latestMailFor(uniq(), { timeoutMs: 600 })).rejects.toThrow(/no mail for/);
  });

  test('matches the address exactly', async () => {
    const to = uniq();
    await send({ to: [`x${to}`] }, 'lookalike', 'prefixed address');
    await expect(latestMailFor(to, { timeoutMs: 600 })).rejects.toThrow(/no mail for/);
  });
});

test.describe('mailpit helper against a fake Mailpit', () => {
  async function fake(handler: RequestListener): Promise<{ url: string; server: Server }> {
    const server = createServer(handler);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address() as AddressInfo;
    return { url: `http://127.0.0.1:${port}`, server };
  }

  const summary = (id: string, to: string) => ({
    ID: id,
    To: [{ Name: '', Address: to }],
    Cc: null,
    Bcc: null,
  });

  test('pages through search results until the exact match', async () => {
    const want = 'a@mapx.test';
    // Newest first: two lookalikes, then the wanted mail; one per page.
    const hits = [summary('1', 'xa@mapx.test'), summary('2', 'ya@mapx.test'), summary('3', want)];
    const starts: string[] = [];
    const { url, server } = await fake((req, res) => {
      const u = new URL(req.url ?? '/', 'http://fake');
      res.setHeader('content-type', 'application/json');
      if (u.pathname === '/api/v1/search') {
        expect(u.searchParams.get('query')).toBe(`addressed:"${want}"`);
        const start = Number(u.searchParams.get('start') ?? 0);
        const limit = Number(u.searchParams.get('limit'));
        starts.push(String(start));
        const page = hits.slice(start, start + limit);
        res.end(
          JSON.stringify({ messages: page, messages_count: hits.length, count: page.length }),
        );
      } else if (u.pathname === '/api/v1/message/3') {
        res.end(
          JSON.stringify({
            ID: '3',
            From: { Name: '', Address: 'f@mapx.test' },
            To: [{ Name: '', Address: want }],
            Cc: null,
            Bcc: null,
            Subject: 'third',
            Text: 't',
            HTML: '',
            Date: '2026-01-01T00:00:00Z',
          }),
        );
      } else {
        res.statusCode = 404;
        res.end('{}');
      }
    });
    try {
      const mail = await latestMailFor(want, { baseUrl: url, pageSize: 1, timeoutMs: 2_000 });
      expect(mail.subject).toBe('third');
      expect(starts).toEqual(['0', '1', '2']);
    } finally {
      server.close();
    }
  });

  test('honours timeoutMs when Mailpit hangs', async () => {
    const { url, server } = await fake(() => {
      /* never answers */
    });
    try {
      const t0 = Date.now();
      await expect(latestMailFor('a@mapx.test', { baseUrl: url, timeoutMs: 300 })).rejects.toThrow(
        /no mail for/,
      );
      expect(Date.now() - t0).toBeLessThan(1_500);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });

  test('reachable: false only when nothing listens', async () => {
    const { url, server } = await fake(() => undefined);
    await new Promise((r) => server.close(r));
    expect(await mailpitReachable(url)).toBe(false);
  });

  test('reachable: true on a JSON answer, throws on HTTP errors and bad JSON', async () => {
    let status = 200;
    let body = '{"Version":"v1"}';
    const { url, server } = await fake((_req, res) => {
      res.statusCode = status;
      res.end(body);
    });
    try {
      expect(await mailpitReachable(url)).toBe(true);
      status = 401;
      await expect(mailpitReachable(url)).rejects.toThrow(/HTTP 401/);
      status = 200;
      body = '<html>';
      await expect(mailpitReachable(url)).rejects.toThrow(/invalid JSON/);
    } finally {
      server.close();
    }
  });
});
