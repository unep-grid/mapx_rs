// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Line chart: the values of one place along an axis, drawn with d3 scales
 * in SVG and the theme's colours. Along time the axis runs left to right;
 * along depth it runs down, the surface at the top, as a water column. The
 * step shown elsewhere (the timeline, the depth scale) is marked in the
 * accent colour, so the chart and its controls read together. A table of
 * the values is there for screen readers.
 */
import { scaleLinear, scaleUtc } from 'd3-scale';
import { line } from 'd3-shape';
import { useLayoutEffect, useRef, useState } from 'react';

import { cn } from '@/lib/utils';

export interface LinePoint {
  /** On the axis: a time (ms) or a depth. */
  axis: number;
  /** NaN: no value there (a gap in the line). */
  value: number;
}

export interface LineChartProps {
  points: readonly LinePoint[];
  /** `time`: the axis left to right; `depth`: the axis down. */
  along: 'time' | 'depth';
  /** The step shown elsewhere, marked; none: no mark. */
  mark?: number | null;
  formatAxis: (axis: number) => string;
  /** The axis ticks, shorter (default: `formatAxis`). */
  formatTick?: (axis: number) => string;
  formatValue: (value: number) => string;
  /** Accessible name: what is drawn, where. */
  label: string;
  /** Column names of the table read by screen readers. */
  axisName: string;
  valueName: string;
  className?: string;
}

/** Room for the tick labels: start, end, top, bottom (px). */
const PAD = { s: 44, e: 8, t: 8, b: 20 };
const TICKS = 4;
/** Room for one tick label across (px). */
const TICK_ROOM = 72;

/** The size of an element, followed (the chart is drawn at its pixel size: text stays crisp). */
function useSize<T extends Element>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const r = el.getBoundingClientRect();
      setSize((s) => (s.w === r.width && s.h === r.height ? s : { w: r.width, h: r.height }));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

const extent = (xs: readonly number[]): [number, number] => {
  const f = xs.filter(Number.isFinite);
  if (f.length === 0) return [0, 1];
  const lo = Math.min(...f);
  const hi = Math.max(...f);
  return lo === hi ? [lo - 1, hi + 1] : [lo, hi];
};

export function LineChart({
  points,
  along,
  mark,
  formatAxis,
  formatTick = formatAxis,
  formatValue,
  label,
  axisName,
  valueName,
  className,
}: LineChartProps) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const down = along === 'depth';
  // As many labels across as fit.
  const acrossTicks = Math.max(2, Math.min(TICKS, Math.floor((w - PAD.s - PAD.e) / TICK_ROOM)));
  const axisDomain = extent(points.map((p) => p.axis));
  const valueDomain = extent(points.map((p) => p.value));
  const across: [number, number] = [PAD.s, Math.max(PAD.s + 1, w - PAD.e)];
  const upDown: [number, number] = [Math.max(PAD.t + 1, h - PAD.b), PAD.t];
  // Time: axis across, value up. Depth: value across, axis down from the surface (0 at the top).
  // Time on calendar ticks within the data; depth from the surface, rounded.
  const axisScale = down
    ? scaleLinear()
        .domain([Math.max(...axisDomain), Math.min(...axisDomain)])
        .range(upDown.slice().reverse())
        .nice(TICKS)
    : scaleLinear().domain(axisDomain).range(across);
  const axisTicks = down
    ? axisScale.ticks(TICKS)
    : scaleUtc().domain(axisDomain).ticks(acrossTicks).map(Number);
  const valueScale = scaleLinear()
    .domain(valueDomain)
    .range(down ? across : upDown)
    .nice(TICKS);
  const xy = (p: LinePoint): [number, number] =>
    down ? [valueScale(p.value), axisScale(p.axis)] : [axisScale(p.axis), valueScale(p.value)];
  const path =
    line<LinePoint>()
      .defined((p) => Number.isFinite(p.value) && Number.isFinite(p.axis))
      .x((p) => xy(p)[0])
      .y((p) => xy(p)[1])(points.slice()) ?? '';
  const xScale = down ? valueScale : axisScale;
  const yScale = down ? axisScale : valueScale;
  const xTicks = down ? valueScale.ticks(acrossTicks) : axisTicks;
  const yTicks = down ? axisTicks : valueScale.ticks(TICKS);
  const formatX = down ? formatValue : formatTick;
  const formatY = down ? formatTick : formatValue;
  const markAt = mark !== null && mark !== undefined ? axisScale(mark) : null;
  const dots = points.length <= 32;
  return (
    <div
      ref={ref}
      data-slot="line-chart"
      className={cn('relative min-h-32 w-full flex-1', className)}>
      {w > 0 && h > 0 && (
        <svg
          role="img"
          aria-label={label}
          width={w}
          height={h}
          className="absolute inset-0 overflow-visible text-meta forced-color-adjust-none">
          <g className="text-muted-foreground" fill="currentColor">
            {yTicks.map((t) => (
              <g key={`y${t}`}>
                <line
                  x1={PAD.s}
                  x2={w - PAD.e}
                  y1={yScale(t)}
                  y2={yScale(t)}
                  stroke="var(--color-border)"
                />
                <text x={PAD.s - 6} y={yScale(t)} dy="0.32em" textAnchor="end">
                  {formatY(t)}
                </text>
              </g>
            ))}
            {xTicks.map((t) => (
              <text key={`x${t}`} x={xScale(t)} y={h - 4} textAnchor="middle">
                {formatX(t)}
              </text>
            ))}
          </g>
          {markAt !== null && Number.isFinite(markAt) && (
            <line
              data-slot="line-chart-mark"
              {...(down
                ? { x1: PAD.s, x2: w - PAD.e, y1: markAt, y2: markAt }
                : { x1: markAt, x2: markAt, y1: PAD.t, y2: h - PAD.b })}
              stroke="var(--color-ring)"
              strokeWidth={2}
            />
          )}
          <path d={path} fill="none" stroke="var(--color-foreground)" strokeWidth={1.5} />
          {dots &&
            points
              .filter((p) => Number.isFinite(p.value))
              .map((p) => {
                const [x, y] = xy(p);
                return <circle key={p.axis} cx={x} cy={y} r={2.5} fill="var(--color-foreground)" />;
              })}
        </svg>
      )}
      <table className="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">{axisName}</th>
            <th scope="col">{valueName}</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.axis}>
              <td>{formatAxis(p.axis)}</td>
              <td>{Number.isFinite(p.value) ? formatValue(p.value) : '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
