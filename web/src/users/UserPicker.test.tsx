// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';

import { axeViolations } from '@/test/axe';

import { decodeMemberPage, type MemberItem } from './search';
import { UserPicker, type UserPickerProps } from './UserPicker';

const PAGE = decodeMemberPage({
  members: [
    { id: '4', email: 'ada@example.org', role: 'admin' },
    { id: '5', email: 'lin@example.org', role: 'member' },
    { id: '6', email: null, role: 'owner' },
    { email: 'nobody@example.org' },
  ],
  total: 3,
  next: null,
  roles: { admin: 1, member: 2, odd: 'x' },
});

const settle = () => act(() => vi.advanceTimersByTimeAsync(250));

function Field({ search }: { search: UserPickerProps['search'] }) {
  const [value, setValue] = useState<MemberItem[]>([{ id: '9', email: null }]);
  return (
    <UserPicker
      label="Members with edit access"
      value={value}
      onChange={setValue}
      search={search}
    />
  );
}

describe('UserPicker', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('picks members told apart by their role, and filters by role', async () => {
    const search = vi.fn<UserPickerProps['search']>(async () => PAGE);
    render(<Field search={search} />);
    const field = screen.getByRole('group', { name: 'Members with edit access' });
    // A stored member whose address is not shown: by its id.
    expect(within(field).getByRole('listitem')).toHaveTextContent('User 9');
    fireEvent.click(within(field).getByRole('button', { name: 'Choose…' }));
    await settle();
    const win = screen.getByRole('dialog', { name: 'Select members' });
    expect(
      within(win)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['ada@example.orgAdmin', 'lin@example.orgMember', 'User 6']);
    fireEvent.click(within(win).getByRole('button', { name: 'Filters' }));
    fireEvent.click(screen.getByRole('combobox', { name: 'Role' }));
    fireEvent.click(screen.getByRole('option', { name: 'Member (2)' }));
    await settle();
    expect(search.mock.lastCall?.[0]).toEqual({
      text: '',
      filters: { role: 'member' },
      sort: '',
      offset: 0,
    });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.click(within(win).getAllByRole('option')[1] as HTMLElement);
    fireEvent.click(within(win).getByRole('button', { name: 'Select (2)' }));
    expect(
      within(field)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['User 9', 'lin@example.org']);
    vi.useRealTimers();
    expect(await axeViolations()).toEqual([]);
  });

  it('only removes when the caller may not search the members', () => {
    const search = vi.fn<UserPickerProps['search']>(async () => PAGE);
    const onChange = vi.fn();
    render(
      <UserPicker
        removeOnly
        label="Members with edit access"
        value={[{ id: '9', email: null }]}
        onChange={onChange}
        search={search}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Choose…' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove User 9' }));
    expect(onChange).toHaveBeenCalledWith([]);
    expect(search).not.toHaveBeenCalled();
  });
});

// D-24: one user picker. Nothing else asks the member search.
describe('the one user picker', () => {
  const src = path.resolve(import.meta.dirname, '..');
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? files(path.join(dir, e.name))
        : /\.tsx?$/.test(e.name) && !/\.(test|gallery)\.tsx?$/.test(e.name)
          ? [path.join(dir, e.name)]
          : [],
    );

  it('is the only code that searches members', () => {
    const others = files(src)
      .map((f) => path.relative(src, f))
      .filter((f) => !['users/search.ts', 'views/edit.ts'].includes(f))
      .filter((f) =>
        /edit\/members|createMemberSearch/.test(readFileSync(path.join(src, f), 'utf8')),
      );
    expect(others).toEqual([]);
  });
});
