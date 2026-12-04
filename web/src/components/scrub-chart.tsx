// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Scrub chart: the values of a place along an axis, the axis itself the
 * control. Along time the steps run across at their true dates and a
 * vertical cursor marks the step shown, its date in a tag under the axis;
 * along depth the levels run down from the surface (evenly spaced: they
 * thicken with depth) and the cursor is horizontal. A press or a drag
 * anywhere on the chart, or the keys, choose the step (one slider, named by
 * what it chooses). Without values the frame, the axis and the cursor stay,
 * with a hint. The curve is smoothed without overshooting (monotone).
 */
import { scaleLinear } from 'd3-scale';
import { curveMonotoneX, curveMonotoneY, line } from 'd3-shape';
import type * as React from 'react';
import { useId, useRef } from 'react';

import { useSize } from '@/lib/use-size';
import { cn } from '@/lib/utils';

import type { LinePoint } from './line-chart';
import { nearestIndex, steppedIndex } from './timeline';

export interface ScrubChartProps {
  /** `time`: steps across (ms); `depth`: levels down from the surface. */
  along: 'time' | 'depth';
  /** Steps of the axis: times ascending, or levels from the surface down. */
  steps: readonly number[];
  index: number;
  onIndexChange: (index: number) => void;
  /** A step as read (the cursor tag, the slider value). */
  formatStep: (step: number) => string;
  /** The ends of the axis (shorter: a year); default `formatStep`. */
  formatEnd?: (step: number) => string;
  /** Values at steps; none: the frame and a hint. */
  points?: readonly LinePoint[] | null;
  formatValue: (value: number) => string;
  /** Accessible name of the control (what it chooses). */
  label: string;
  /** What the curve shows, where (its table's caption). */
  chartLabel?: string;
  /** Shown in the frame without values. */
  hint?: string;
  axisName: string;
  valueName: string;
  disabled?: boolean;
  className?: string;
}

/** Room around the plot: start (value or level labels; over time without values: none), end, top, bottom (axis labels). */
const PAD = { s: 48, e: 12, t: 10, b: 26 };
const TICKS = 4;
/** At most this many step ticks along the axis. */
const MAX_TICKS = 120;
/** Mean width of a character of the axis text (px). */
const CHAR = 7;

const extent = (xs: readonly number[]): [number, number] => {
  const f = xs.filter(Number.isFinite);
  if (f.length === 0) return [0, 1];
  const lo = Math.min(...f);
  const hi = Math.max(...f);
  return lo === hi ? [lo - 1, hi + 1] : [lo, hi];
};

export function ScrubChart({
  along,
  steps,
  index,
  onIndexChange,
  formatStep,
  formatEnd = formatStep,
  points,
  formatValue,
  label,
  chartLabel,
  hint,
  axisName,
  valueName,
  disabled,
  className,
}: ScrubChartProps) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const dragging = useRef(false);
  const hintId = useId();
  const down = along === 'depth';
  const n = steps.length;
  const i = Math.min(n - 1, Math.max(0, index));
  const valued = (points ?? []).some((p) => Number.isFinite(p.value) && Number.isFinite(p.axis));
  const x0 = down || valued ? PAD.s : PAD.e;
  const x1 = Math.max(x0 + 1, w - PAD.e);
  const y0 = PAD.t;
  const y1 = Math.max(y0 + 1, h - PAD.b);
  const first = steps[0] ?? 0;
  const last = steps[n - 1] ?? first;
  // The axis: time by date across; depth by level down.
  const axis = down
    ? scaleLinear()
        .domain([0, Math.max(1, n - 1)])
        .range([y0, y1])
    : scaleLinear()
        .domain(first === last ? [first - 1, last + 1] : [first, last])
        .range([x0, x1]);
  const at = (k: number) => (down ? axis(k) : axis(steps[k] ?? first));
  const values = scaleLinear()
    .domain(extent((points ?? []).map((p) => p.value)))
    .range(down ? [x0, x1] : [y1, y0])
    .nice(TICKS);
  const levelOf = new Map(steps.map((s, k) => [s, k]));
  const xy = (p: LinePoint): [number, number] =>
    down
      ? [values(p.value), axis(levelOf.get(p.axis) ?? nearestIndex(steps, p.axis))]
      : [axis(p.axis), values(p.value)];
  const shown = (points ?? []).filter((p) => Number.isFinite(p.value) && Number.isFinite(p.axis));
  // Gaps (no value at a step) break the curve: nothing is drawn where nothing was read.
  const path =
    shown.length > 1
      ? (line<LinePoint>()
          .defined((p) => Number.isFinite(p.value) && Number.isFinite(p.axis))
          .curve(down ? curveMonotoneY : curveMonotoneX)
          .x((p) => xy(p)[0])
          .y((p) => xy(p)[1])(points ?? []) ?? '')
      : '';
  const cursor = at(i);
  const here = points?.find((p) => p.axis === steps[i] && Number.isFinite(p.value)) ?? null;
  const dot = here ? xy(here) : null;
  // Step ticks along the axis, thinned so they never merge.
  const ticks: number[] = [];
  for (let k = 0, lastAt = -Infinity; k < n; k++) {
    const p = at(k);
    if (Math.abs(p - lastAt) * MAX_TICKS < Math.abs((down ? y1 - y0 : x1 - x0) || 1)) continue;
    ticks.push(p);
    lastAt = p;
  }
  const valueTicks = shown.length ? values.ticks(TICKS) : [];

  /** The step under the pointer. */
  const pick = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    const k = down
      ? Math.round(axis.invert(e.clientY - r.top))
      : nearestIndex(steps, axis.invert(e.clientX - r.left));
    const next = Math.min(n - 1, Math.max(0, k));
    if (next !== i) onIndexChange(next);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    // Along depth, down goes deeper.
    const key = down
      ? e.key === 'ArrowDown'
        ? 'ArrowUp'
        : e.key === 'ArrowUp'
          ? 'ArrowDown'
          : e.key
      : e.key;
    const next = steppedIndex(key, i, n);
    if (next === null) return;
    e.preventDefault();
    if (next !== i) onIndexChange(next);
  };

  const tag = n > 0 ? formatStep(steps[i] ?? first) : '';
  // Widths of the texts (px, estimated), to keep an end label from running
  // under the tag: across, the tag is centred at the cursor (kept inside).
  const wide = (text: string) => text.length * CHAR + 8;
  const tagRoom = down ? 16 : wide(tag);
  const tagAt = down ? cursor : Math.min(x1 - tagRoom / 2, Math.max(x0 + tagRoom / 2, cursor));
  const startText = n > 0 ? formatEnd(first) : '';
  const endText = n > 0 ? formatEnd(last) : '';
  const showStart = down
    ? Math.abs(cursor - y0) > tagRoom
    : tagAt - tagRoom / 2 > x0 + wide(startText);
  const showEnd = down ? Math.abs(y1 - cursor) > tagRoom : tagAt + tagRoom / 2 < x1 - wide(endText);

  const empty = !shown.length;
  return (
    <div
      ref={ref}
      data-slot="scrub-chart"
      className={cn('relative min-h-36 w-full flex-1', className)}>
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-orientation={down ? 'vertical' : 'horizontal'}
        aria-valuemin={0}
        aria-valuemax={Math.max(0, n - 1)}
        aria-valuenow={i}
        aria-valuetext={tag}
        aria-disabled={disabled || n < 2 || undefined}
        aria-describedby={empty && hint ? hintId : undefined}
        onKeyDown={disabled ? undefined : onKeyDown}
        onPointerDown={(e) => {
          if (disabled || n < 2) return;
          dragging.current = true;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          pick(e);
        }}
        onPointerMove={(e) => dragging.current && pick(e)}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
        className={cn(
          'absolute inset-0 cursor-pointer touch-none rounded-sm select-none',
          'outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring',
          disabled && 'cursor-default opacity-50',
        )}>
        {w > 0 && h > 0 && (
          <svg
            aria-hidden="true"
            width={w}
            height={h}
            className="absolute inset-0 overflow-visible text-meta forced-color-adjust-none">
            {/* The frame: grid of values, the axis, its step ticks. */}
            <g stroke="var(--color-border)">
              {valueTicks.map((t) =>
                down ? (
                  <line key={t} x1={values(t)} x2={values(t)} y1={y0} y2={y1} />
                ) : (
                  <line key={t} x1={x0} x2={x1} y1={values(t)} y2={values(t)} />
                ),
              )}
              <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} fill="none" />
            </g>
            <g stroke="var(--color-muted-foreground)">
              {ticks.map((p) =>
                down ? (
                  <line key={p} x1={x0 - 4} x2={x0} y1={p} y2={p} />
                ) : (
                  <line key={p} x1={p} x2={p} y1={y1} y2={y1 + 4} />
                ),
              )}
            </g>
            <g className="text-muted-foreground" fill="currentColor">
              {valueTicks.map((t) =>
                down ? (
                  <text key={t} x={values(t)} y={y1 + 16} textAnchor="middle">
                    {formatValue(t)}
                  </text>
                ) : (
                  <text key={t} x={x0 - 8} y={values(t)} dy="0.32em" textAnchor="end">
                    {formatValue(t)}
                  </text>
                ),
              )}
              {n > 0 &&
                (down ? (
                  <>
                    {showStart && (
                      <text x={x0 - 8} y={y0} dy="0.32em" textAnchor="end">
                        {startText}
                      </text>
                    )}
                    {showEnd && (
                      <text x={x0 - 8} y={y1} dy="0.32em" textAnchor="end">
                        {endText}
                      </text>
                    )}
                  </>
                ) : (
                  <>
                    {showStart && (
                      <text x={x0} y={y1 + 18} textAnchor="start">
                        {startText}
                      </text>
                    )}
                    {showEnd && (
                      <text x={x1} y={y1 + 18} textAnchor="end">
                        {endText}
                      </text>
                    )}
                  </>
                ))}
            </g>
            {path && (
              <path d={path} fill="none" stroke="var(--color-foreground)" strokeWidth={1.75} />
            )}
            {/* The cursor, its point on the curve, and the step it is at. */}
            <g data-slot="scrub-chart-cursor">
              {down ? (
                <line
                  x1={x0}
                  x2={x1}
                  y1={cursor}
                  y2={cursor}
                  stroke="var(--color-ring)"
                  strokeWidth={1.5}
                />
              ) : (
                <line
                  x1={cursor}
                  x2={cursor}
                  y1={y0}
                  y2={y1}
                  stroke="var(--color-ring)"
                  strokeWidth={1.5}
                />
              )}
              {dot && (
                <circle
                  cx={dot[0]}
                  cy={dot[1]}
                  r={4.5}
                  fill="var(--color-ring)"
                  stroke="var(--color-background)"
                  strokeWidth={2}
                />
              )}
              {down ? (
                <text
                  x={x0 - 8}
                  y={cursor}
                  dy="0.32em"
                  textAnchor="end"
                  className="fill-foreground tabular-nums">
                  {tag}
                </text>
              ) : (
                <text
                  x={tagAt}
                  y={y1 + 18}
                  textAnchor="middle"
                  className="fill-foreground tabular-nums">
                  {tag}
                </text>
              )}
            </g>
          </svg>
        )}
      </div>
      {empty && hint && (
        <p
          id={hintId}
          className="pointer-events-none absolute inset-x-12 top-1/3 text-center text-small text-muted-foreground">
          {hint}
        </p>
      )}
      {shown.length > 0 && (
        <table className="sr-only">
          <caption>{chartLabel ?? label}</caption>
          <thead>
            <tr>
              <th scope="col">{axisName}</th>
              <th scope="col">{valueName}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => (
              <tr key={p.axis}>
                <td>{formatStep(p.axis)}</td>
                <td>{formatValue(p.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
