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

const COUNTRIES: SearchSelectOption[] = [
  { value: 'CHE', label: 'Switzerland', meta: 'CHE' },
  { value: 'FRA', label: 'France', meta: 'FRA' },
  { value: 'KEN', label: 'Kenya', meta: 'KEN' },
  { value: 'BRA', label: 'Brazil', meta: 'BRA' },
  { value: 'IND', label: 'India', meta: 'IND' },
];

function SingleSample() {
  const [value, setValue] = useState('iucn_cat');
  return (
    <div className="max-w-sm" {...sid('search-select/single')}>
      <SearchSelect
        label="Primary attribute"
        value={value}
        onChange={(v) => setValue(v)}
        options={ATTRIBUTES}
        placeholder="Search among attributes…"
      />
    </div>
  );
}

function MultiSample() {
  const [value, setValue] = useState<SearchSelectOption[]>(COUNTRIES.slice(0, 2));
  return (
    <div className="max-w-md" {...sid('search-select/multiple')}>
      <SearchSelect
        multiple
        label="Highlighted countries"
        value={value}
        onChange={setValue}
        options={COUNTRIES}
        hint="Type to filter; Backspace removes the last chip."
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
    'Unified searchable combobox: single choice or multiple chips, backed by local options or async server search.',
  use: [
    'Any single choice with dozens/hundreds of options (primary view attribute, source layer).',
    'Any multiple choice with removable chips (countries, secondary attributes, projects, users).',
  ],
  dontUse: ['Short fixed single-choice lists (≤ 10 options): use Select.'],
  a11y: [
    'ARIA 1.2 combobox with listbox in the flow (never clipped by a FloatingWindow).',
    'Keyboard: ArrowDown, ArrowUp, Enter, Escape; Backspace removes the last chip in multiple mode.',
  ],
  tokens: ['border-input', 'bg-background', 'bg-popover', 'surface-faded (chips)', 'ring (focus)'],
  decision: {
    choice: 'One unified SearchSelect combobox replacing ChipPicker and searchable CheckList.',
    why: 'Eliminates overlapping picker components across views, projects, and upload forms.',
  },
  exports: [
    'SearchSelectOption',
    'SingleSearchSelectProps',
    'MultiSearchSelectProps',
    'SearchSelectProps',
    'SearchSelect',
  ],
  examples: [
    {
      id: 'single',
      title: 'Single choice (primary attribute)',
      render: () => <SingleSample />,
    },
    {
      id: 'multiple',
      title: 'Multiple choice with removable chips (countries)',
      render: () => <MultiSample />,
    },
  ],
});
