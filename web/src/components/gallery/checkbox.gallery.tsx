// SPDX-License-Identifier: GPL-3.0-or-later
import type * as React from 'react';

import { defineEntry } from '@/gallery/entry';
import type { ForcedStateProps } from '@/gallery/force-state';
import { forced, LabelledControl, Row } from '@/gallery/parts';

import { Checkbox } from '../ui/checkbox';

const SAMPLES: {
  label: string;
  state: string;
  props: React.ComponentProps<typeof Checkbox> & ForcedStateProps;
}[] = [
  { label: 'Unchecked', state: 'unchecked', props: {} },
  { label: 'Checked', state: 'checked', props: { defaultChecked: true } },
  { label: 'Mixed', state: 'mixed', props: { checked: 'indeterminate' } },
  { label: 'Focus', state: 'focus', props: forced('focus-visible') },
  { label: 'Disabled', state: 'disabled', props: { disabled: true } },
  {
    label: 'Disabled checked',
    state: 'disabled-checked',
    props: { disabled: true, defaultChecked: true },
  },
  {
    label: 'Disabled mixed',
    state: 'disabled-mixed',
    props: { disabled: true, checked: 'indeterminate' },
  },
  { label: 'Invalid', state: 'invalid', props: { 'aria-invalid': true } },
  {
    label: 'Invalid checked',
    state: 'invalid-checked',
    props: { 'aria-invalid': true, defaultChecked: true },
  },
];

export default defineEntry({
  id: 'checkbox',
  name: 'Checkbox',
  group: 'Forms',
  status: 'stable',
  file: 'components/ui/checkbox.tsx',
  board: '04',
  purpose:
    'An on/off choice that takes effect when the form is saved, or one of several in a list.',
  use: ['Options in a form, rows of a matrix (roles), items of a short list (CheckList).'],
  dontUse: [
    'A setting that applies at once: use Switch.',
    'A labelled row in a form: use CheckRow in Form fields.',
    'Filters with counts: use Facets.',
  ],
  a11y: [
    'Radix checkbox: role checkbox, aria-checked (mixed for indeterminate), Space toggles.',
    'Always labelled.',
  ],
  tokens: [
    'muted-foreground (outline)',
    'ring (checked, as legacy accent-color)',
    'ring (focus)',
    'destructive (invalid)',
  ],
  decision: {
    choice: 'One checkbox; a border stays in forced colours.',
    why: 'Toggles never rely on fill alone (docs/design.md, accessibility).',
  },
  exports: ['checkboxClass', 'Checkbox'],
  examples: [
    {
      id: 'states',
      title: 'States',
      render: () => (
        // #region states
        <Row label="States">
          {SAMPLES.map(({ label, state, props }) => (
            <LabelledControl key={state} label={label} state={`checkbox/${state}`}>
              {(id) => <Checkbox id={id} {...props} />}
            </LabelledControl>
          ))}
        </Row>
        // #endregion
      ),
    },
  ],
});
