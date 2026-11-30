// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { forced, Row, sid } from '@/gallery/parts';

import { Slider } from '../ui/slider';

function SliderExample() {
  // #region states
  const [value, setValue] = useState([40]);
  return (
    <div className="flex max-w-sm flex-col gap-4">
      <Row label={`Single value: ${value[0]}`}>
        <Slider
          value={value}
          onValueChange={setValue}
          aria-label="Opacity"
          {...sid('slider/single')}
        />
      </Row>
      <Row label="Range">
        <Slider
          defaultValue={[20, 70]}
          thumbLabels={['Minimum year', 'Maximum year']}
          {...sid('slider/range')}
        />
      </Row>
      <Row label="Disabled">
        <Slider defaultValue={[60]} disabled aria-label="Disabled" {...sid('slider/disabled')} />
      </Row>
      <Row label="Thumb hover, thumb focus">
        <div className="flex w-full flex-col gap-4">
          <div {...forced('hover')} {...sid('slider/thumb-hover')}>
            <Slider defaultValue={[30]} aria-label="Hover" />
          </div>
          <div {...forced('focus-visible')} {...sid('slider/thumb-focus')}>
            <Slider defaultValue={[70]} aria-label="Focus" />
          </div>
        </div>
      </Row>
      <Row label="Vertical">
        <div className="h-32" {...sid('slider/vertical')}>
          <Slider defaultValue={[50]} orientation="vertical" aria-label="Elevation" />
        </div>
      </Row>
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'slider',
  name: 'Slider',
  group: 'Forms',
  status: 'stable',
  file: 'components/ui/slider.tsx',
  board: '04',
  purpose: 'A value or a range picked along a scale.',
  use: ['Opacity, a year range, a numeric filter of a view.'],
  dontUse: ['An exact value people type: use a number field (TextField).'],
  a11y: [
    'role slider per thumb, each named (thumbLabels for a range); arrow keys, Home, End, Page keys.',
  ],
  tokens: ['primary (range)', 'muted (track)', 'ring (focus)'],
  decision: {
    choice: 'Radix slider, one look for single and range values.',
    why: 'Keyboard and touch work the same for every scale in MapX.',
  },
  exports: ['SliderProps', 'Slider'],
  examples: [
    {
      id: 'states',
      title: 'Single, range, disabled, states, vertical',
      render: () => <SliderExample />,
    },
  ],
});
