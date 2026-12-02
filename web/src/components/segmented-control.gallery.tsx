// SPDX-License-Identifier: GPL-3.0-or-later
import { Palette, Ruler } from 'lucide-react';
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { Row, sid } from '@/gallery/parts';

import { SegmentedControl } from './segmented-control';

function Example() {
  // #region modes
  const [mode, setMode] = useState<'colors' | 'sizes'>('colors');
  const [method, setMethod] = useState('jenks');
  return (
    <div className="flex max-w-md flex-col gap-4">
      <Row label="With icons">
        <span {...sid('segmented-control/icons')}>
          <SegmentedControl
            aria-label="Mode"
            value={mode}
            onValueChange={setMode}
            options={[
              { value: 'colors', label: 'Colours', icon: Palette },
              { value: 'sizes', label: 'Sizes', icon: Ruler },
            ]}
          />
        </span>
      </Row>
      <Row label="Stretched" className="items-stretch">
        <SegmentedControl
          aria-label="Method"
          stretch
          value={method}
          onValueChange={setMethod}
          options={[
            { value: 'jenks', label: 'Jenks' },
            { value: 'quantile', label: 'Quantile' },
            { value: 'equal_interval', label: 'Equal' },
            { value: 'heads_tails', label: 'Head/tail' },
          ]}
        />
      </Row>
      <Row label="Disabled">
        <SegmentedControl
          aria-label="Disabled"
          disabled
          value="a"
          onValueChange={() => {}}
          options={[
            { value: 'a', label: 'One' },
            { value: 'b', label: 'Two' },
          ]}
        />
      </Row>
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'segmented-control',
  name: 'Segmented control',
  group: 'Forms',
  status: 'stable',
  file: 'components/segmented-control.tsx',
  purpose: 'One choice among two to five, all visible, in one compact control.',
  use: ['Modes and methods in an editor: colours or sizes, numeric or categories.'],
  dontUse: [
    'More than five choices or long labels: Select.',
    'Switching panels of the side panel: Tabs.',
    'On / off: Switch.',
  ],
  a11y: [
    'A labelled group of toggle buttons (aria-pressed); arrow keys move, Space or Enter chooses.',
    'Always one chosen: pressing the chosen segment keeps it.',
    'In forced colours the chosen segment keeps a border.',
  ],
  tokens: [
    'surface-faded (track)',
    'background (chosen)',
    'muted-foreground (rest)',
    'ring (focus)',
  ],
  decision: {
    choice: 'A muted track with the chosen segment raised, not a row of buttons.',
    why: 'Reads as one setting with exclusive values; quieter than bordered buttons in dense editors.',
  },
  exports: ['SegmentedOption', 'SegmentedControlProps', 'SegmentedControl'],
  examples: [{ id: 'modes', title: 'Modes, stretched, disabled', render: () => <Example /> }],
});
