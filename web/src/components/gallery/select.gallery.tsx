// SPDX-License-Identifier: GPL-3.0-or-later
import { Check } from 'lucide-react';
import { useId } from 'react';
import type * as React from 'react';

import { defineEntry } from '@/gallery/entry';
import type { ForcedState } from '@/gallery/force-state';
import { forced, Row, sid, Specimen } from '@/gallery/parts';
import { cn } from '@/lib/utils';

import {
  Select,
  SelectContent,
  selectContentClass,
  SelectGroup,
  SelectItem,
  selectItemClass,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '../ui/select';

function BasemapSelect({
  label,
  state,
  hint,
  size,
  invalid,
  force,
  ...rootProps
}: React.ComponentProps<typeof Select> & {
  label: string;
  state: string;
  hint?: string;
  size?: 'sm' | 'default';
  invalid?: boolean;
  force?: ForcedState;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className="flex w-56 flex-col gap-1" {...sid(state)}>
      <label htmlFor={id} className="text-small">
        {label}
      </label>
      <Select {...rootProps}>
        <SelectTrigger
          id={id}
          size={size}
          aria-invalid={invalid || undefined}
          aria-describedby={hint ? hintId : undefined}
          {...forced(force)}>
          <SelectValue placeholder="Choose" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectLabel>Basemaps</SelectLabel>
            <SelectItem value="streets">Streets</SelectItem>
            <SelectItem value="satellite">Satellite</SelectItem>
            <SelectSeparator />
            <SelectItem value="none" disabled>
              None
            </SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
      {hint && (
        <p id={hintId} className="text-meta text-destructive">
          {hint}
        </p>
      )}
    </div>
  );
}

export default defineEntry({
  id: 'select',
  name: 'Select',
  group: 'Forms',
  status: 'stable',
  file: 'components/ui/select.tsx',
  board: '04',
  purpose: 'One choice among a short fixed list, in a styled list box.',
  use: ['A short fixed list where the styled list helps: basemaps, units, groups with labels.'],
  dontUse: [
    'A labelled form field: SelectField in Form fields (native select, tied label and hint).',
    'Many or server-side items (users, projects, sources): use Chip picker.',
    'Actions: use Dropdown menu.',
  ],
  a11y: [
    'Radix Select: combobox trigger, listbox, typeahead, arrow keys.',
    'Open, the rest of the page is aria-hidden and focus stays in the list.',
  ],
  tokens: ['border-border', 'background', 'accent (highlighted)', 'ring (focus)'],
  decision: {
    choice: 'Kept for styled lists; forms use the native SelectField.',
    why: 'Native selects are the most robust on touch and with assistive technology; the styled one is for lists that need groups or a compact toolbar.',
  },
  exports: [
    'Select',
    'SelectGroup',
    'SelectValue',
    'selectTriggerClass',
    'SelectTrigger',
    'selectContentClass',
    'SelectContent',
    'SelectLabel',
    'selectItemClass',
    'SelectItem',
    'SelectSeparator',
    'SelectScrollUpButton',
    'SelectScrollDownButton',
  ],
  examples: [
    {
      id: 'states',
      title: 'States (open any live one)',
      render: () => (
        // #region states
        <Row label="Placeholder, value, small, focus, disabled, invalid">
          <BasemapSelect label="Basemap" state="select/placeholder" />
          <BasemapSelect label="With value" state="select/value" defaultValue="satellite" />
          <BasemapSelect label="Small" state="select/small" size="sm" defaultValue="streets" />
          <BasemapSelect
            label="Focus"
            state="select/focus"
            defaultValue="streets"
            force="focus-visible"
          />
          <BasemapSelect label="Disabled" state="select/disabled" disabled defaultValue="streets" />
          <BasemapSelect label="Invalid" state="select/invalid" hint="Required" invalid />
        </Row>
        // #endregion
      ),
    },
    {
      id: 'open',
      title: 'Open (static preview)',
      render: () => (
        // #region open
        <Specimen>
          <div className={cn(selectContentClass, 'relative w-48 p-1')}>
            <div
              className="px-2 py-1.5 text-meta text-muted-foreground"
              {...sid('select/open/label')}>
              Basemaps
            </div>
            <div className={selectItemClass} {...sid('select/open/selected')}>
              Streets
              <Check className="absolute end-2 size-4" />
            </div>
            <div
              className={selectItemClass}
              data-highlighted=""
              {...sid('select/open/highlighted')}>
              Satellite
            </div>
            <div className="-mx-1 my-1 h-px bg-border" {...sid('select/open/separator')} />
            <div className={selectItemClass} data-disabled="" {...sid('select/open/disabled')}>
              None
            </div>
          </div>
        </Specimen>
        // #endregion
      ),
    },
  ],
});
