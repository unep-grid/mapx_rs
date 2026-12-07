// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { sid } from '@/gallery/parts';

import { MEMBER_ROLES, type MemberItem } from './search';
import { UserPicker, type UserPickerProps } from './UserPicker';

/** A project of the gallery: 230 members. */
const MEMBERS: MemberItem[] = Array.from({ length: 230 }, (_, i) => ({
  id: String(i + 1),
  email: `${['ada', 'lin', 'omar', 'yuki', 'ines'][i % 5]}.${String(i + 1).padStart(3, '0')}@example.org`,
  role: MEMBER_ROLES[i % 7 === 0 ? 2 : i % 3 === 0 ? 1 : 0],
}));

const mockSearch: UserPickerProps['search'] = async (request) => {
  await new Promise((r) => setTimeout(r, 150));
  const text = request.text.toLowerCase();
  const matched = MEMBERS.filter((m) => !text || m.email?.includes(text));
  const asked = matched.filter((m) => !request.filters.role || m.role === request.filters.role);
  const end = request.offset + 20;
  const roles: Record<string, number> = {};
  for (const m of matched) if (m.role) roles[m.role] = (roles[m.role] ?? 0) + 1;
  return {
    items: asked.slice(request.offset, end),
    total: asked.length,
    next: end < asked.length ? end : null,
    facets: { roles },
  };
};

function Sample() {
  // #region editors
  const [value, setValue] = useState<MemberItem[]>(MEMBERS.slice(3, 5));
  return (
    <div className="max-w-md" {...sid('user-picker/editors')}>
      <UserPicker
        label="Members with edit access"
        value={value}
        onChange={setValue}
        search={mockSearch}
      />
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'user-picker',
  name: 'User picker',
  group: 'Forms',
  status: 'stable',
  file: 'users/UserPicker.tsx',
  purpose:
    'The one way to choose members of a project: a SearchPicker over the member search of the server.',
  use: [
    'Every choice of users among the members of a project (editors of a view, later readers, contacts, roles).',
  ],
  dontUse: [
    'Groups of roles (a short fixed list): SearchSelect or Select.',
    'A full list of members in a dropdown: projects have thousands.',
  ],
  anatomy: [
    { part: 'Row', role: 'The address (members see addresses, never the public) and the role.' },
    { part: 'Filter', role: 'By role, with the count of what the text matches.' },
  ],
  a11y: ['Those of SearchPicker and SearchBrowser.'],
  tokens: ['Those of Picker field and Search browser; nothing of its own.'],
  decision: {
    choice: 'Users are a resolver of the search browser, not a component of their own (D-24).',
    why: 'The same search, filters, pages and chips as sources: a change of the browser shows in both.',
  },
  exports: [],
  examples: [{ id: 'editors', title: 'Editors of a view', render: () => <Sample /> }],
});
