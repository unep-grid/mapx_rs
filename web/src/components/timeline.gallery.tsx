// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { Row, sid } from '@/gallery/parts';

import { Timeline } from './timeline';

const DAY = 86_400_000;
const START = Date.UTC(2026, 0, 6);
/** Daily for two months, then weekly, a gap of a month, then daily again. */
const STEPS = [
  ...Array.from({ length: 60 }, (_, i) => START + i * DAY),
  ...Array.from({ length: 6 }, (_, i) => START + (60 + i * 7) * DAY),
  ...Array.from({ length: 20 }, (_, i) => START + (132 + i) * DAY),
];
const date = new Intl.DateTimeFormat('en', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

function Example() {
  // #region steps
  const [index, setIndex] = useState(STEPS.length - 1);
  const format = (v: number) => date.format(v);
  return (
    <div className="flex max-w-md flex-col gap-4">
      <Row label="Irregular steps" className="items-stretch">
        <div className="w-full" {...sid('timeline/steps')}>
          <p className="text-title tabular-nums">{format(STEPS[index] ?? START)}</p>
          <Timeline
            values={STEPS}
            index={index}
            onIndexChange={setIndex}
            format={format}
            label="Date shown"
          />
        </div>
      </Row>
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'timeline',
  name: 'Timeline',
  group: 'Map grammar',
  status: 'stable',
  file: 'components/timeline.tsx',
  purpose: 'Choose a step of a time axis; each step is a tick at its true date.',
  use: ['The time widget of 4D cube views, and of time-enabled rasters.'],
  dontUse: ['A range of dates to filter by: the time filter of a view.', 'A number: SliderField.'],
  a11y: [
    'A slider named by what it chooses; its value reads as the date.',
    'Arrow keys move one step, Page Up / Page Down a tenth, Home / End to the ends.',
  ],
  tokens: ['muted-foreground (ticks, end dates)', 'primary (thumb, range)'],
  decision: {
    choice: 'Ticks at the true dates of the steps, the thumb snapping to the nearest one.',
    why: 'Data cadence changes (daily, monthly, gaps): evenly spaced steps would hide it.',
  },
  exports: ['steppedIndex', 'nearestIndex', 'tickPath', 'TimelineProps', 'Timeline'],
  examples: [{ id: 'steps', title: 'Irregular steps', render: () => <Example /> }],
});
