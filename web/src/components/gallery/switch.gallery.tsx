// SPDX-License-Identifier: GPL-3.0-or-later
import type * as React from 'react';

import { defineEntry } from '@/gallery/entry';
import type { ForcedStateProps } from '@/gallery/force-state';
import { forced, LabelledControl, Row } from '@/gallery/parts';

import { Switch } from '../ui/switch';

const SAMPLES: {
  label: string;
  state: string;
  props: React.ComponentProps<typeof Switch> & ForcedStateProps;
}[] = [
  { label: 'Off', state: 'off', props: {} },
  { label: 'On', state: 'on', props: { defaultChecked: true } },
  { label: 'Focus', state: 'focus', props: forced('focus-visible') },
  { label: 'Disabled off', state: 'disabled-off', props: { disabled: true } },
  { label: 'Disabled on', state: 'disabled-on', props: { disabled: true, defaultChecked: true } },
  { label: 'Invalid', state: 'invalid', props: { 'aria-invalid': true } },
];

export default defineEntry({
  id: 'switch',
  name: 'Switch',
  group: 'Forms',
  status: 'stable',
  file: 'components/ui/switch.tsx',
  board: '04',
  purpose: 'A setting that applies at once, on or off.',
  use: ['Live settings: show the legend, enable overlap estimation, union vs intersection.'],
  dontUse: [
    'A choice saved with a form: use Checkbox.',
    'Toggling a map layer: the view item ring toggle.',
  ],
  a11y: [
    'role switch, aria-checked; Space toggles.',
    'The thumb stays distinct from the track in forced colours.',
  ],
  tokens: ['ring (on, as legacy accent-color)', 'border (off track)', 'ring (focus)'],
  decision: {
    choice: 'Switch for immediate effect only.',
    why: 'A switch that waits for Save misleads: users expect it to act.',
  },
  exports: ['switchClass', 'switchThumbClass', 'Switch'],
  examples: [
    {
      id: 'states',
      title: 'States',
      render: () => (
        // #region states
        <Row label="States">
          {SAMPLES.map(({ label, state, props }) => (
            <LabelledControl key={state} label={label} state={`switch/${state}`}>
              {(id) => <Switch id={id} {...props} />}
            </LabelledControl>
          ))}
        </Row>
        // #endregion
      ),
    },
  ],
});
