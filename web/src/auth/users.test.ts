// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';

import { decodeUsers, deleteUser, listUsers, setUserDisabled } from './users';

describe('users', () => {
  it('decodes the accounts as untrusted', () => {
    expect(
      decodeUsers({
        users: [{ id: 3, email: 'a@x.org', projects: 2, isRoot: true }, { email: 'no id' }],
        total: 9,
      }),
    ).toEqual({
      users: [
        {
          id: 3,
          email: 'a@x.org',
          isValidated: false,
          isDisabled: false,
          lastVisitAt: null,
          projects: 2,
          isRoot: true,
          isProjectCreator: false,
        },
      ],
      total: 9,
    });
  });

  it('calls the root routes, the error codes kept', async () => {
    const ok = vi.fn(async () => new Response(JSON.stringify({ users: [], total: 0 })));
    await listUsers('a b', 50, 50, undefined, ok);
    expect(ok).toHaveBeenCalledWith(
      '/api/users?q=a+b&offset=50&limit=50',
      expect.objectContaining({ method: 'GET' }),
    );
    const put = vi.fn(async () => new Response(JSON.stringify({ disabled: true })));
    expect(await setUserDisabled(3, true, put)).toEqual({ ok: true, value: true });
    expect(put).toHaveBeenCalledWith(
      '/api/users/3/disabled',
      expect.objectContaining({ method: 'PUT', body: '{"disabled":true}' }),
    );
    const blocked = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: 'last_admin', projects: ['P'] }), { status: 409 }),
    );
    expect(await deleteUser(3, blocked)).toEqual({
      ok: false,
      error: 'last_admin',
      projects: ['P'],
    });
  });
});
