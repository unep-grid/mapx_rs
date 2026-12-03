// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { Row, sid } from '@/gallery/parts';

import { ScrubChart } from './scrub-chart';

const DAY = 86_400_000;
const START = Date.UTC(2021, 0, 1);
/** Weekly steps over four years. */
const WEEKS = Array.from({ length: 210 }, (_, i) => START + i * 7 * DAY);
/** A seasonal temperature. */
const SEASONS = WEEKS.map((axis, i) => ({
  axis,
  value: 17 + 4 * Math.sin((i / 52) * 2 * Math.PI) + Math.sin(i / 5) * 0.6,
}));
const LEVELS = [-0.5, -1.5, -3.8, -11.4, -29.4, -92.3, -266, -763, -1942];
const PROFILE = LEVELS.map((axis, i) => ({ axis, value: 21 - i * 2.1 + (i > 5 ? 3 : 0) }));
const date = new Intl.DateTimeFormat('en', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const year = new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'UTC' });
const celsius = (v: number) => `${v.toFixed(0)} °C`;
const metres = (v: number) => `${v} m`;

function Time({ empty }: { empty?: boolean }) {
  // #region time
  const [index, setIndex] = useState(100);
  return (
    <div className="flex h-56 w-full max-w-xl">
      <ScrubChart
        along="time"
        steps={WEEKS}
        index={index}
        onIndexChange={setIndex}
        formatStep={(ms) => date.format(ms)}
        formatEnd={(ms) => year.format(ms)}
        points={empty ? null : SEASONS}
        formatValue={celsius}
        label="Date shown"
        chartLabel="Over time, at 41.9° N, 7.0° E"
        hint="Pick a point on the map to see its values"
        axisName="Date"
        valueName="Value"
      />
    </div>
  );
  // #endregion
}

function Depth() {
  // #region depth
  const [index, setIndex] = useState(3);
  return (
    <div className="flex h-64 w-full max-w-sm">
      <ScrubChart
        along="depth"
        steps={LEVELS}
        index={index}
        onIndexChange={setIndex}
        formatStep={metres}
        points={PROFILE}
        formatValue={celsius}
        label="Depth shown"
        chartLabel="By depth, at 41.9° N, 7.0° E"
        axisName="Depth"
        valueName="Value"
      />
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'scrub-chart',
  name: 'Scrub chart',
  group: 'Map grammar',
  status: 'stable',
  file: 'components/scrub-chart.tsx',
  purpose: 'The values of a place along time or depth, the axis itself choosing the step shown.',
  use: ['The 4D cube widget: over time (dates across) or by depth (levels down).'],
  dontUse: [
    'Values that do not drive a step (a plain series): LineChart.',
    'Choosing a step with no values to show: Timeline or DepthScale.',
  ],
  a11y: [
    'One slider named by what it chooses; its value reads as the step; arrow keys move a step (down goes deeper).',
    'A table of the values, named by what and where, for screen readers; the hint describes the slider when empty.',
  ],
  tokens: [
    'ring (cursor, point)',
    'foreground (curve, step tag)',
    'border (frame, grid)',
    'muted-foreground (axis)',
  ],
  decision: {
    choice:
      'Press or drag anywhere on the chart to choose the step; ends labelled, the step tagged at the cursor.',
    why: 'The axis already lays the steps out: a separate timeline repeats it and takes room.',
  },
  exports: ['ScrubChartProps', 'ScrubChart'],
  examples: [
    {
      id: 'time',
      title: 'Over time',
      render: () => (
        <Row label="Weekly, four years" className="items-stretch">
          <div className="w-full" {...sid('scrub-chart/time')}>
            <Time />
          </div>
        </Row>
      ),
    },
    {
      id: 'empty',
      title: 'No place yet',
      render: () => (
        <Row label="Frame, axis and hint" className="items-stretch">
          <div className="w-full" {...sid('scrub-chart/empty')}>
            <Time empty />
          </div>
        </Row>
      ),
    },
    {
      id: 'depth',
      title: 'By depth',
      render: () => (
        <Row label="Profile, surface at the top" className="items-stretch">
          <div className="w-full" {...sid('scrub-chart/depth')}>
            <Depth />
          </div>
        </Row>
      ),
    },
  ],
});
