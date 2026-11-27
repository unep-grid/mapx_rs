// SPDX-License-Identifier: GPL-3.0-or-later
import { changesOf, createMembersApi, decodeMembers, type Member, memberErrorKey, ticked, toggle } from './members';

const SAVED: Member[] = [
  { id: 1, email: 'a@x.org', role: 'admin', contact: true },
  { id: 2, email: 'b@x.org', role: 'publisher', contact: false },
  { id: 3, email: 'c@x.org', role: 'member', contact: false },
];
const get = (list: Member[], id: number) => list.find((m) => m.id === id);

describe('role matrix', () => {
  it('ticks the columns a role includes', () => {
    expect(['contact', 'admin', 'publisher', 'member'].map((c) => ticked(SAVED[1] as Member, c as 'admin'))).toEqual([false, false, true, true]);
  });

  it('ticks the lower roles with a higher one, and unticks the higher ones with a lower one', () => {
    expect(get(toggle(SAVED, 3, 'admin', true), 3)).toMatchObject({ role: 'admin' });
    expect(get(toggle(SAVED, 2, 'publisher', false), 2)).toMatchObject({ role: 'member' });
    expect(get(toggle(SAVED, 2, 'member', false), 2)).toMatchObject({ role: null });
    // Losing admin loses the contact too.
    expect(get(toggle(SAVED, 1, 'admin', false), 1)).toMatchObject({ role: 'publisher', contact: false });
  });

  it('keeps one contact: a new one is admin and replaces the previous', () => {
    const next = toggle(SAVED, 3, 'contact', true);
    expect(get(next, 3)).toMatchObject({ role: 'admin', contact: true });
    expect(get(next, 1)).toMatchObject({ role: 'admin', contact: false });
  });

  it('lists the changes and what each user gains or loses', () => {
    const draft = toggle(toggle(SAVED, 3, 'contact', true), 2, 'member', false);
    expect(changesOf(SAVED, draft)).toEqual({
      changes: [
        { userId: 1, role: 'admin', contact: false },
        { userId: 2, role: null, contact: false },
        { userId: 3, role: 'admin', contact: true },
      ],
      summary: [
        { email: 'a@x.org', added: [], removed: ['contact'] },
        { email: 'b@x.org', added: [], removed: ['publisher', 'member'] },
        { email: 'c@x.org', added: ['contact', 'admin', 'publisher'], removed: [] },
      ],
    });
    expect(changesOf(SAVED, SAVED).changes).toEqual([]);
  });
});

describe('members API', () => {
  it('decodes the list, dropping bad rows', () => {
    expect(decodeMembers({ members: [...SAVED, { id: 'x' }, { id: 4, email: 'd', role: 'boss' }] })).toEqual(SAVED);
    expect(decodeMembers(null)).toEqual([]);
  });

  it('calls the routes and answers the error codes', async () => {
    const fetchFn = vi.fn(async () => Response.json({ members: SAVED }));
    const api = createMembersApi(fetchFn);
    await expect(api.update('P', [{ userId: 3, role: null, contact: false }])).resolves.toEqual({ ok: true, members: SAVED });
    expect(fetchFn).toHaveBeenCalledWith('/api/projects/P/members', {
      credentials: 'same-origin',
      method: 'PUT',
      body: JSON.stringify({ changes: [{ userId: 3, role: null, contact: false }] }),
      headers: { 'content-type': 'application/json' },
    });
    const refused = createMembersApi(vi.fn(async () => Response.json({ error: 'no_account' }, { status: 404 })));
    await expect(refused.add('P', 'n@x.org')).resolves.toEqual({ ok: false, error: 'no_account' });
    const offline = createMembersApi(vi.fn(async () => Promise.reject(new Error('offline'))));
    await expect(offline.list('P')).resolves.toEqual({ ok: false, error: 'failed' });
    expect(memberErrorKey('one_contact')).toBe('project_roles_error_multiple_contacts');
    expect(memberErrorKey('weird')).toBe('app_members_failed');
  });
});
