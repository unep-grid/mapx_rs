// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { LoginButton } from './LoginButton';
import { type Result, type Session, SessionContext } from './session';

const SIGNED_IN = {
  status: 'signed_in',
  user: { id: 1, email: 'ada@example.org', language: 'en' },
} as const;
const ACCOUNT = {
  user: { email: 'ada@example.org', language: null },
  memberships: [{ projectId: 'P', title: { en: 'World' }, role: 'admin' }],
};

function setup(routes: (url: string, init?: RequestInit) => Response) {
  const fetchFn = vi.fn(async (url: string, init?: RequestInit) => routes(url, init));
  vi.stubGlobal('fetch', fetchFn);
  const session = {
    subscribe: () => () => {},
    getSnapshot: () => SIGNED_IN,
    refresh: vi.fn(async () => {}),
    requestCode: vi.fn(async (): Promise<Result> => ({ ok: true })),
    signIn: vi.fn(async (): Promise<Result> => ({ ok: true })),
    signOut: vi.fn(async (): Promise<Result> => ({ ok: true })),
  } satisfies Session;
  render(
    <SessionContext value={session}>
      <LoginButton />
    </SessionContext>,
  );
  fireEvent.click(screen.getByRole('button', { name: /User status/ }));
  return { session, fetchFn };
}

afterEach(() => vi.unstubAllGlobals());

describe('AccountPanel', () => {
  it('shows the memberships and the mail language, and changes the address by a code', async () => {
    const { session, fetchFn } = setup((url) => {
      if (url === '/api/auth/account/email/code')
        return new Response('{"sent":true}', { status: 202 });
      if (url === '/api/auth/account/email')
        return new Response(JSON.stringify({ user: { email: 'new@example.org' } }));
      return new Response(JSON.stringify(ACCOUNT));
    });
    const dialog = await screen.findByRole('dialog', { name: 'User status' });
    expect(await within(dialog).findByText('World')).toBeInTheDocument();
    expect(within(dialog).getByText('Administrator')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Language of the mails')).toHaveValue('');
    fireEvent.click(within(dialog).getByText('Change the e-mail address'));
    fireEvent.change(within(dialog).getByLabelText('New e-mail address'), {
      target: { value: 'new@example.org' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send' }));
    const codeBox = await within(dialog).findByLabelText('Code sent to new@example.org');
    fireEvent.change(codeBox, { target: { value: 'aaabbbcccdddeee' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(session.refresh).toHaveBeenCalled());
    expect(fetchFn).toHaveBeenCalledWith(
      '/api/auth/account/email',
      expect.objectContaining({
        body: JSON.stringify({ email: 'new@example.org', code: 'AAA-BBB-CCC-DDD-EEE' }),
      }),
    );
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('deletes the account only with its address typed again, and says what blocks it', async () => {
    setup((_url, init) =>
      init?.method === 'DELETE'
        ? new Response(JSON.stringify({ error: 'last_admin', projects: ['SOLO'] }), { status: 409 })
        : new Response(JSON.stringify(ACCOUNT)),
    );
    const dialog = await screen.findByRole('dialog', { name: 'User status' });
    await within(dialog).findByText('World');
    fireEvent.click(within(dialog).getByText('Delete my account'));
    const remove = within(dialog).getByRole('button', { name: 'Delete' });
    expect(remove).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Type ada@example.org to confirm'), {
      target: { value: 'ADA@example.org' },
    });
    expect(remove).toBeEnabled();
    fireEvent.click(remove);
    expect(await within(dialog).findByText(/^You are the only admin/)).toHaveTextContent(
      'You are the only admin of these projects: give one another admin first. SOLO',
    );
  });
});
