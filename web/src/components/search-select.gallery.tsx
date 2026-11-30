// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { sid } from '@/gallery/parts';

import { SearchSelect, type SearchSelectOption } from './search-select';

const ATTRIBUTES: SearchSelectOption[] = [
  { value: 'wdpa_pid', label: 'wdpa_pid', meta: 'text' },
  { value: 'name', label: 'name', meta: 'text' },
  { value: 'iucn_cat', label: 'iucn_cat', meta: 'text' },
  { value: 'rep_area', label: 'rep_area', meta: 'numeric' },
  { value: 'gis_area', label: 'gis_area', meta: 'numeric' },
  { value: 'status_yr', label: 'status_yr', meta: 'integer' },
  { value: 'iso3', label: 'iso3', meta: 'text' },
];

function Sample() {
  const [value, setValue] = useState('iucn_cat');
  return (
    <div className="max-w-sm" {...sid('search-select/sample')}>
      <SearchSelect
        label="Primary attribute"
        value={value}
        onChange={setValue}
        options={ATTRIBUTES}
        placeholder="Search among attributes…"
        hint="Use SearchSelect when a single choice may have dozens or hundreds of options."
      />
    </div>
  );
}

export default defineEntry({
  id: 'search-select',
  name: 'Search select',
  group: 'Forms',
  status: 'stable',
  file: 'components/search-select.tsx',
  purpose:
    'Single-choice searchable combobox for long or dynamic lists (view attributes, layers, countries).',
  use: [
    'Any single-value selector that can exceed ~15 options (e.g. primary attribute of a vector view).',
  ],
  dontUse: [
    'Short fixed lists (≤ 10 options): use Select.',
    'Multiple selection with chips: use Chip picker.',
  ],
  a11y: [
    'ARIA 1.2 combobox with listbox in the flow (never clipped by a FloatingWindow).',
    'Keyboard navigation: ArrowDown, ArrowUp, Enter, Escape.',
  ],
  tokens: ['border-input', 'bg-background', 'bg-popover', 'ring (focus)', 'text-link (selected)'],
  decision: {
    choice:
      'Dedicated SearchSelect for single-choice long lists alongside ChipPicker (multi-choice).',
    why: 'A native <select> breaks down on tables with hundreds of attributes; SearchSelect brings instant filtering with the same MapX field grammar.',
  },
  exports: ['SearchSelectOption', 'SearchSelectProps', 'SearchSelect'],
  examples: [
    {
      id: 'sample',
      title: 'Filterable single attribute selector',
      render: () => <Sample />,
    },
  ],
});
