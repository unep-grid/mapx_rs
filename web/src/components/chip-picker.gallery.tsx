// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';

import { ChipPicker, type PickerOption } from './chip-picker';

const PEOPLE: PickerOption[] = Array.from({ length: 2000 }, (_, i) => ({
  id: String(i + 1),
  label: `user-${i + 1}@example.org`,
}));

/** A server search, simulated: the first matches only, never the full list. */
async function searchPeople(text: string, signal: AbortSignal): Promise<PickerOption[]> {
  await new Promise((r) => setTimeout(r, 150));
  if (signal.aborted) return [];
  const q = text.toLowerCase();
  return PEOPLE.filter((p) => p.label.includes(q)).slice(0, 20);
}

function PickerExample() {
  // #region server
  const [editors, setEditors] = useState<PickerOption[]>([
    { id: 'group:editors', label: 'Editors' },
    { id: '98', label: 'user-98@example.org' },
  ]);
  return (
    <ChipPicker
      label="Edit access groups"
      value={editors}
      onChange={setEditors}
      options={[
        { id: 'group:editors', label: 'Editors', hint: 'Every editor of the project' },
        { id: 'group:self', label: 'Myself' },
      ]}
      search={searchPeople}
      placeholder="Search members"
    />
  );
  // #endregion
}

function SingleExample() {
  // #region single
  const [layer, setLayer] = useState<PickerOption[]>([
    { id: 'wdpa', label: 'WDPA, protected areas' },
  ]);
  return (
    <ChipPicker
      label="Source layer"
      value={layer}
      onChange={setLayer}
      single
      options={[
        { id: 'wdpa', label: 'WDPA, protected areas' },
        { id: 'rivers', label: 'Rivers' },
        { id: 'lakes', label: 'Lakes' },
      ]}
      placeholder="Search sources"
    />
  );
  // #endregion
}

export default defineEntry({
  id: 'chip-picker',
  name: 'Chip picker',
  group: 'Forms',
  status: 'stable',
  file: 'components/chip-picker.tsx',
  purpose:
    'Choose among many items: type to search the server, the chosen ones as removable chips.',
  use: [
    'Users, projects, sources: thousands of users, hundreds of projects.',
    'Access groups mixed with members; a single source layer (single).',
  ],
  dontUse: [
    'A short fixed list: CheckList or SelectField in Form fields.',
    'Never render a full list of users or projects.',
  ],
  anatomy: [
    { part: 'chips', role: 'The chosen items, each with a remove button.' },
    { part: 'search box', role: 'Types to search (200 ms debounce); stale answers are ignored.' },
    {
      part: 'list',
      role: 'Matches below, in the flow (a window never clips it); "Showing N of M".',
    },
  ],
  a11y: [
    'ARIA 1.2 combobox with a listbox; arrow keys, Enter picks, Escape closes the list only.',
    'Backspace in an empty box removes the last chip; each remove button is named "Remove …".',
    'IME composition is respected.',
  ],
  tokens: ['border-input', 'surface-contrast (chips)', 'accent (active option)'],
  decision: {
    choice: 'Every picker of users, projects or sources is this one.',
    why: 'Legacy listed every user in a select; MapX has thousands (AGENTS.md rule).',
  },
  exports: ['PickerOption', 'ChipPickerProps', 'ChipPicker'],
  examples: [
    {
      id: 'server',
      title: 'Groups and members, searched as you type',
      render: () => <PickerExample />,
    },
    { id: 'single', title: 'One choice (a source layer)', render: () => <SingleExample /> },
  ],
});
