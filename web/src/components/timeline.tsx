// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Timeline: a slider over the steps of a time axis, each step a tick at
 * its true date, so the cadence of the data shows (daily, then monthly, a
 * gap). The thumb snaps to a step; the arrow keys move one step, Page Up /
 * Page Down a tenth, Home / End to the ends. Its value reads as the date.
 */
import type * as React from 'react';

import { Slider } from '@/components/ui/slider';
import { cn } from '@/lib/utils';

/** The step a key moves to from `index` among `n`; null for another key. */
export function steppedIndex(key: string, index: number, n: number): number | null {
  const page = Math.max(1, Math.round(n / 10));
  const at = (i: number) => Math.min(n - 1, Math.max(0, i));
  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp':
      return at(index + 1);
    case 'ArrowLeft':
    case 'ArrowDown':
      return at(index - 1);
    case 'PageUp':
      return at(index + page);
    case 'PageDown':
      return at(index - page);
    case 'Home':
      return 0;
    case 'End':
      return n - 1;
    default:
      return null;
  }
}

/** The index of the value nearest `v` in sorted `values`. */
export function nearestIndex(values: readonly number[], v: number): number {
  let lo = 0;
  let hi = values.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((values[mid] ?? 0) < v) lo = mid + 1;
    else hi = mid;
  }
  const prev = values[lo - 1];
  return prev !== undefined && v - prev < (values[lo] ?? 0) - v ? lo - 1 : lo;
}

export interface TimelineProps {
  /** The steps, sorted (ms since the epoch, or any number). */
  values: readonly number[];
  index: number;
  onIndexChange: (index: number) => void;
  /** A step as read: a date at the axis' granularity. */
  format: (value: number) => string;
  /** Accessible name. */
  label: string;
  disabled?: boolean;
  className?: string;
}

export function Timeline({
  values,
  index,
  onIndexChange,
  format,
  label,
  disabled,
  className,
}: TimelineProps) {
  const n = values.length;
  const first = values[0] ?? 0;
  const last = values[n - 1] ?? first;
  const span = last - first || 1;
  const current = values[Math.min(n - 1, Math.max(0, index))] ?? first;
  const ticks = tickPath(values);
  const onKeyDown = (e: React.KeyboardEvent) => {
    const next = steppedIndex(e.key, index, n);
    if (next === null) return;
    e.preventDefault();
    if (next !== index) onIndexChange(next);
  };
  return (
    <div data-slot="timeline" className={cn('flex flex-col gap-1', className)}>
      {/* Inset by half a thumb: a tick sits under the thumb's centre at every step. */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1000 8"
        preserveAspectRatio="none"
        className="mx-2 block h-2 w-[calc(100%-1rem)] text-muted-foreground">
        <path d={ticks} stroke="currentColor" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      </svg>
      <Slider
        aria-label={label}
        min={first}
        max={n > 1 ? last : first + 1}
        step={1}
        value={[current]}
        valueText={format}
        disabled={disabled || n < 2}
        onKeyDown={onKeyDown}
        onValueChange={([v]) => {
          if (v === undefined) return;
          const next = nearestIndex(values, v);
          if (next !== index) onIndexChange(next);
        }}
      />
      {n > 0 && (
        <div className="flex justify-between gap-2 text-meta text-muted-foreground tabular-nums">
          <span>{format(first)}</span>
          {n > 1 && <span>{format(last)}</span>}
        </div>
      )}
    </div>
  );
}

/** At most this many ticks across the axis: denser steps would merge into a bar. */
const MAX_TICKS = 160;

/**
 * The ticks of the steps as one path (thousands of steps stay one element),
 * on a 0–1000 axis: a tick at least 1/MAX_TICKS of the span after the last
 * one drawn, so a dense axis keeps its gaps without turning solid.
 */
export function tickPath(values: readonly number[]): string {
  const first = values[0] ?? 0;
  const span = (values[values.length - 1] ?? first) - first || 1;
  let last = -Infinity;
  let d = '';
  for (const v of values) {
    const x = ((v - first) / span) * 1000;
    if (x - last < 1000 / MAX_TICKS) continue;
    d += `M${x} 0V8`;
    last = x;
  }
  return d;
}
