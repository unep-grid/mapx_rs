// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { Row, sid } from '@/gallery/parts';

import { TimeChart } from './time-chart';

const DAY = 86_400_000;
const START = Date.UTC(2026, 10, 1);
const STEPS = Array.from({ length: 32 }, (_, i) => START + i * DAY);
/** A sea temperature cooling through November. */
const POINTS = STEPS.map((axis, i) => ({ axis, value: 20.4 - i * 0.12 + Math.sin(i / 3) * 0.4 }));
const date = new Intl.DateTimeFormat('en', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const format = (v: number) => date.format(v);
const celsius = (v: number) => `${v.toFixed(1)} °C`;

function Example({ withSeries }: { withSeries: boolean }) {
  // #region chart
  const [index, setIndex] = useState(20);
  return (
    <div className="flex w-full max-w-lg flex-col gap-2">
      <p className="text-title tabular-nums">{format(STEPS[index] ?? START)}</p>
      <TimeChart
        values={STEPS}
        index={index}
        onIndexChange={setIndex}
        format={format}
        label="Date shown"
        series={
          withSeries
            ? {
                points: POINTS,
                formatValue: celsius,
                label: 'Over time, at 41.9° N, 7.0° E',
                axisName: 'Date',
                valueName: 'Value',
              }
            : null
        }
      />
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'time-chart',
  name: 'Time chart',
  group: 'Map grammar',
  status: 'stable',
  file: 'components/time-chart.tsx',
  purpose: 'Choose a step of a time axis, with the values of a place over the same steps above it.',
  use: ['The 4D cube widget: compact without a place, the curve once a point is picked.'],
  dontUse: ['Values by depth (another axis): LineChart along depth.', 'A step alone: Timeline.'],
  a11y: [
    'The timeline is the control (a slider named by what it chooses).',
    'The chart is an image named by what it draws and where, with a table of its values for screen readers.',
  ],
  tokens: ['ring (step shown)', 'foreground (curve)', 'border (grid)'],
  decision: {
    choice: 'The timeline is the axis of the chart: one strip of steps, lined up with the curve.',
    why: 'A chart and a separate timeline repeat the same axis and take twice the height.',
  },
  exports: ['TimeSeries', 'TimeChartProps', 'TimeChart'],
  examples: [
    {
      id: 'compact',
      title: 'Compact (no place)',
      render: () => (
        <Row label="Timeline alone" className="items-stretch">
          <div className="w-full" {...sid('time-chart/compact')}>
            <Example withSeries={false} />
          </div>
        </Row>
      ),
    },
    {
      id: 'series',
      title: 'With the values of a place',
      render: () => (
        <Row label="Curve over the steps" className="items-stretch">
          <div className="w-full" {...sid('time-chart/series')}>
            <Example withSeries />
          </div>
        </Row>
      ),
    },
  ],
});
