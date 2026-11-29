// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';

import {
  confirmEmail,
  decodeAccount,
  deleteAccount,
  fetchAccount,
  requestEmailCode,
} from './account';

describe('account', () => {
  it('decodes the account and its memberships as untrusted', () => {
    expect(
      decodeAccount({
        user: { email: 'a@x.org', language: 'fr' },
        memberships: [{ projectId: 'P', title: { en: 'World' }, role: 'admin' }, { title: 'x' }],
      }),
    ).toEqual({
      email: 'a@x.org',
      language: 'fr',
      memberships: [{ projectId: 'P', title: { en: 'World' }, role: 'admin' }],
    });
    expect(decodeAccount({ user: {} })).toBeNull();
  });

  it('calls the account routes and keeps the error codes', async () => {
    const ok = vi.fn(
      async () => new Response(JSON.stringify({ user: { email: 'a@x.org' }, memberships: [] })),
    );
    expect((await fetchAccount(ok)).ok).toBe(true);
    expect(ok).toHaveBeenCalledWith(
      '/api/auth/account',
      expect.objectContaining({ method: 'GET', credentials: 'same-origin' }),
    );
    const sent = vi.fn(async () => new Response('{"sent":true}', { status: 202 }));
    await requestEmailCode('n@x.org', sent);
    expect(sent).toHaveBeenCalledWith(
      '/api/auth/account/email/code',
      expect.objectContaining({ method: 'POST', body: '{"email":"n@x.org"}' }),
    );
    const changed = vi.fn(async () => new Response(JSON.stringify({ user: { email: 'N@x.org' } })));
    expect(await confirmEmail('n@x.org', 'AAA', changed)).toEqual({ ok: true, value: 'N@x.org' });
    const blocked = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: 'last_admin', projects: ['SOLO'] }), { status: 409 }),
    );
    expect(await deleteAccount('a@x.org', blocked)).toEqual({
      ok: false,
      error: 'last_admin',
      projects: ['SOLO'],
    });
    const gone = vi.fn(async () => new Response(null, { status: 204 }));
    expect(await deleteAccount('a@x.org', gone)).toEqual({ ok: true, value: true });
  });
});
