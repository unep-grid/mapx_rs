// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { type Session, SessionContext, type SessionState } from '@/auth/session';
import { axeViolations } from '@/test/axe';
import { ThemeProvider } from '@/theme/ThemeProvider';

import type { Member, MembersApi, MembersResult } from './members';
import { MembersDialog } from './MembersDialog';

const SAVED: Member[] = [
  { id: 1, email: 'me@x.org', role: 'admin', contact: true },
  { id: 2, email: 'pub@x.org', role: 'publisher', contact: false },
  { id: 3, email: 'mem@x.org', role: 'member', contact: false },
];

function session(id: number): Session {
  const state = {
    status: 'signed_in',
    user: { id, email: 'me@x.org', language: 'en' },
  } as SessionState;
  return {
    subscribe: () => () => {},
    getSnapshot: () => state,
    refresh: async () => {},
    requestCode: async () => ({ ok: true }),
    signIn: async () => ({ ok: true }),
    signOut: async () => ({ ok: true }),
  };
}

function fakeApi(
  update: MembersResult = { ok: true, members: SAVED },
  add: MembersResult = { ok: false, error: 'no_account' },
): MembersApi {
  return {
    list: vi.fn(async () => ({ ok: true as const, members: structuredClone(SAVED) })),
    update: vi.fn(async () => update),
    add: vi.fn(async () => add),
  };
}

async function open(api: MembersApi, onSaved = vi.fn()) {
  render(
    <ThemeProvider>
      <SessionContext value={session(1)}>
        <MembersDialog projectId="P" open onOpenChange={() => {}} onSaved={onSaved} api={api} />
      </SessionContext>
    </ThemeProvider>,
  );
  const dialog = await screen.findByRole('dialog', { name: 'Project Roles Matrix' });
  await within(dialog).findByRole('table');
  return { dialog, onSaved };
}

const cell = (dialog: HTMLElement, role: string, email: string) =>
  within(dialog).getByRole('checkbox', { name: `${role}: ${email}` });

describe('MembersDialog', () => {
  it('shows the roles, keeps my own admin role, and saves the recap of the changes', async () => {
    const api = fakeApi();
    const { dialog, onSaved } = await open(api);
    expect(cell(dialog, 'Publisher', 'pub@x.org')).toBeChecked();
    expect(cell(dialog, 'Admin', 'pub@x.org')).not.toBeChecked();
    expect(cell(dialog, 'Admin', 'me@x.org')).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Save changes (0)' })).toBeDisabled();

    fireEvent.click(cell(dialog, 'Contact', 'mem@x.org'));
    expect(cell(dialog, 'Admin', 'mem@x.org')).toBeChecked();
    expect(cell(dialog, 'Contact', 'me@x.org')).not.toBeChecked();
    fireEvent.click(cell(dialog, 'Member', 'pub@x.org'));
    expect(cell(dialog, 'Publisher', 'pub@x.org')).not.toBeChecked();

    const recap = within(dialog).getByRole('region', {
      name: 'The following changes will be applied:',
    });
    expect(recap).toHaveTextContent('pub@x.org: removed Publisher, Member');
    expect(recap).toHaveTextContent('mem@x.org: added Contact, Admin, Publisher');
    await act(async () =>
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes (3)' })),
    );
    expect(api.update).toHaveBeenCalledWith('P', [
      { userId: 1, role: 'admin', contact: false, expected: { role: 'admin', contact: true } },
      { userId: 2, role: null, contact: false, expected: { role: 'publisher', contact: false } },
      { userId: 3, role: 'admin', contact: true, expected: { role: 'member', contact: false } },
    ]);
    expect(onSaved).toHaveBeenCalled();
  });

  it('says why the API refused, and adds an existing account by its address', async () => {
    const api = fakeApi(
      { ok: false, error: 'one_contact' },
      {
        ok: true,
        members: [...SAVED, { id: 4, email: 'new@x.org', role: 'member', contact: false }],
      },
    );
    const { dialog } = await open(api);
    fireEvent.click(cell(dialog, 'Admin', 'mem@x.org'));
    await act(async () =>
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes (1)' })),
    );
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      'Only one contact is allowed per project',
    );

    fireEvent.change(within(dialog).getByLabelText('Add an existing account by its address'), {
      target: { value: 'new@x.org' },
    });
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Add' })));
    expect(api.add).toHaveBeenCalledWith('P', 'new@x.org');
    expect(cell(dialog, 'Member', 'new@x.org')).toBeChecked();
    // The edit in progress stays.
    expect(cell(dialog, 'Admin', 'mem@x.org')).toBeChecked();
    expect(within(dialog).getByRole('status')).toHaveTextContent('new@x.org added as a member');
  });

  it('filters by address and passes axe', async () => {
    const { dialog } = await open(fakeApi());
    fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Filter by address' }), {
      target: { value: 'PUB' },
    });
    expect(within(dialog).getAllByRole('row')).toHaveLength(2);
    expect(await axeViolations(dialog)).toEqual([]);
  });
});
