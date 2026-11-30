// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { UsersWindow } from './UsersWindow';

const USERS = {
  users: [
    {
      id: 1,
      email: 'ana@x.org',
      isValidated: true,
      isDisabled: false,
      lastVisitAt: '2026-11-20T10:00:00Z',
      projects: 2,
      isRoot: false,
      isProjectCreator: true,
    },
    {
      id: 2,
      email: 'root@x.org',
      isValidated: true,
      isDisabled: false,
      lastVisitAt: null,
      projects: 0,
      isRoot: true,
      isProjectCreator: true,
    },
  ],
  total: 2,
};

afterEach(() => vi.unstubAllGlobals());

describe('UsersWindow', () => {
  it('lists the accounts with their flags, disables one, deletes one after a confirmation, never root', async () => {
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/users/1/disabled') return new Response(JSON.stringify({ disabled: true }));
      if (init?.method === 'DELETE') return new Response(null, { status: 204 });
      return new Response(JSON.stringify(USERS));
    });
    vi.stubGlobal('fetch', fetchFn);
    render(<UsersWindow onClose={() => {}} />);
    const table = await screen.findByRole('table', { name: 'Manage users' });
    const ana = (await within(table).findByRole('rowheader', { name: 'ana@x.org' })).closest(
      'tr',
    ) as HTMLElement;
    expect(ana).toHaveTextContent('Project creator');
    const root = within(table)
      .getByRole('rowheader', { name: 'root@x.org' })
      .closest('tr') as HTMLElement;
    expect(within(root).queryByRole('button')).toBeNull();
    fireEvent.click(within(ana).getByRole('button', { name: 'Disable: ana@x.org' }));
    await waitFor(() => expect(ana).toHaveTextContent('Disabled'));
    expect(within(ana).getByRole('button', { name: 'Enable: ana@x.org' })).toBeInTheDocument();
    fireEvent.click(within(ana).getByRole('button', { name: 'Delete: ana@x.org' }));
    // Clean ConfirmDialog modal opens, focusing Cancel first.
    const modal = await screen.findByRole('alertdialog', { name: 'Delete this account?' });
    expect(within(modal).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(await axeViolations(document.body)).toEqual([]);
    fireEvent.click(within(modal).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(fetchFn).toHaveBeenCalledWith(
        '/api/users/1',
        expect.objectContaining({ method: 'DELETE' }),
      ),
    );
    // Out of the list, without a reload; focus on the next row's first action.
    await waitFor(() =>
      expect(within(table).queryByRole('rowheader', { name: 'ana@x.org' })).toBeNull(),
    );
    expect(screen.getByText('1 accounts')).toBeInTheDocument();
    expect(document.activeElement).toBe(
      document.querySelector('[data-user-id="2"] button') ?? screen.getByRole('searchbox'),
    );
  });

  it('searches by address as you type', async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify(USERS)));
    vi.stubGlobal('fetch', fetchFn);
    render(<UsersWindow onClose={() => {}} />);
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Search accounts by address' }), {
      target: { value: 'ana' },
    });
    await waitFor(() =>
      expect(fetchFn).toHaveBeenLastCalledWith(
        expect.stringContaining('/api/users?q=ana'),
        expect.anything(),
      ),
    );
  });
});
