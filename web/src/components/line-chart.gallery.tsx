// SPDX-License-Identifier: GPL-3.0-or-later
import { defineEntry } from '@/gallery/entry';
import { Row, sid } from '@/gallery/parts';

import { LineChart } from './line-chart';

const DAY = 86_400_000;
const START = Date.UTC(2026, 0, 6);
/** A made-up sea temperature over 40 days, with a gap. */
const SERIES = Array.from({ length: 40 }, (_, i) => ({
  axis: START + i * DAY,
  value: i >= 18 && i < 21 ? Number.NaN : 26 + 1.4 * Math.sin(i / 5) + i * 0.02,
}));
/** A made-up temperature profile. */
const PROFILE = [0, -10, -30, -60, -100, -200, -400, -800, -1500].map((d) => ({
  axis: d,
  value: 4 + 22 * Math.exp(d / 180),
}));
const date = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const degrees = (v: number) => `${v.toFixed(1)} °C`;

function Example() {
  // #region series
  return (
    <div className="flex max-w-md flex-col gap-4">
      <Row label="Along time" className="items-stretch">
        <div className="flex h-48 w-full" {...sid('line-chart/time')}>
          <LineChart
            points={SERIES}
            along="time"
            mark={START + 30 * DAY}
            formatAxis={(v) => date.format(v)}
            formatValue={degrees}
            label="Sea temperature at 12.3° N, 45.6° W, over time"
            axisName="Date"
            valueName="Temperature"
          />
        </div>
      </Row>
      <Row label="Along depth" className="items-stretch">
        <div className="flex h-60 w-full" {...sid('line-chart/depth')}>
          <LineChart
            points={PROFILE}
            along="depth"
            mark={-100}
            formatAxis={(v) => `${v} m`}
            formatValue={degrees}
            label="Sea temperature at 12.3° N, 45.6° W, by depth"
            axisName="Depth"
            valueName="Temperature"
          />
        </div>
      </Row>
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'line-chart',
  name: 'Line chart',
  group: 'Map grammar',
  status: 'stable',
  file: 'components/line-chart.tsx',
  purpose: 'The values of one place along time, or down a water column.',
  use: ['The series widget of 4D cube views (a point picked on the map).'],
  dontUse: [
    'Counts of a band: Histogram.',
    'Charts of full dashboards (several series, bars, pies): ECharts (D-9).',
  ],
  a11y: [
    'An image named by what it draws and where; a table of the values for screen readers.',
    'The step shown elsewhere is a mark, not a colour alone: its value is in the widget.',
  ],
  tokens: [
    'foreground (line, points)',
    'ring (step shown)',
    'border (grid)',
    'muted-foreground (ticks)',
  ],
  decision: {
    choice: 'd3 scales in SVG at pixel size; depth runs down; the step shown marked in the accent.',
    why: 'Theme tokens apply as they are, text stays crisp, and the mark ties the chart to the timeline and the depth scale.',
  },
  exports: ['LinePoint', 'LineChartProps', 'CHART_INSET', 'LineChart'],
  examples: [{ id: 'series', title: 'Along time and depth', render: () => <Example /> }],
});
