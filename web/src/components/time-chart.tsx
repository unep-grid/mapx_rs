// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Time chart: a timeline whose steps are the axis of a line chart above it.
 * Without a series it is the timeline alone (compact); with one, the curve
 * grows above the same steps, lined up with them, the step shown marked
 * across both. The timeline names the first and last steps; the chart, its
 * values.
 */
import { cn } from '@/lib/utils';

import { CHART_INSET, LineChart, type LinePoint } from './line-chart';
import { Timeline } from './timeline';

/** Half the slider thumb: the timeline's ticks are inset by it. */
const THUMB_HALF = 8;

export interface TimeSeries {
  points: readonly LinePoint[];
  formatValue: (value: number) => string;
  /** Accessible name of the chart: what is drawn, where. */
  label: string;
  axisName: string;
  valueName: string;
}

export interface TimeChartProps {
  /** Steps (ms), ascending. */
  values: readonly number[];
  index: number;
  onIndexChange: (index: number) => void;
  /** A step as read. */
  format: (ms: number) => string;
  /** Accessible name of the timeline. */
  label: string;
  /** The values of a place over the steps; none: the timeline alone. */
  series?: TimeSeries | null;
  disabled?: boolean;
  className?: string;
}

export function TimeChart({
  values,
  index,
  onIndexChange,
  format,
  label,
  series,
  disabled,
  className,
}: TimeChartProps) {
  const first = values[0] ?? 0;
  const last = values[values.length - 1] ?? first;
  return (
    <div data-slot="time-chart" className={cn('flex flex-col', className)}>
      {series && (
        <LineChart
          className="min-h-36"
          points={series.points}
          along="time"
          domain={[first, last]}
          axisLabels={false}
          mark={values[index] ?? null}
          formatAxis={format}
          formatValue={series.formatValue}
          label={series.label}
          axisName={series.axisName}
          valueName={series.valueName}
        />
      )}
      <div
        style={
          series
            ? {
                paddingInlineStart: CHART_INSET.start - THUMB_HALF,
                paddingInlineEnd: CHART_INSET.end - THUMB_HALF,
              }
            : undefined
        }>
        <Timeline
          values={values}
          index={index}
          onIndexChange={onIndexChange}
          format={format}
          label={label}
          disabled={disabled}
        />
      </div>
    </div>
  );
}
