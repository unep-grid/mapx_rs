// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Depth scale: a vertical slider over the levels of a depth axis, the
 * surface at the top. Levels are evenly spaced (they thicken with depth: a
 * metric scale would crush the surface ones), each named beside the track
 * as room allows (every few when short), the chosen one always. The
 * arrow keys move one level, Page Up / Page Down a tenth, Home / End to the
 * ends. Its value reads as the depth with its unit. `ends`: a tick per
 * level (as room allows), only the surface, the bottom and the chosen
 * level named (a rail beside a chart).
 */
import type * as React from 'react';

import { Slider } from '@/components/ui/slider';
import { useSize } from '@/lib/use-size';
import { cn } from '@/lib/utils';

import { steppedIndex } from './timeline';

/** Height of a level name, with room around it (px). */
const NAME_ROOM = 18;

export interface DepthScaleProps {
  /** Levels from the surface down. */
  values: readonly number[];
  index: number;
  onIndexChange: (index: number) => void;
  /** A level as read, with its unit. */
  format: (value: number) => string;
  /** Accessible name. */
  label: string;
  disabled?: boolean;
  /** Ticks, the ends and the chosen level named only. */
  ends?: boolean;
  className?: string;
}

export function DepthScale({
  values,
  index,
  onIndexChange,
  format,
  label,
  disabled,
  ends,
  className,
}: DepthScaleProps) {
  const n = values.length;
  const [names, { h }] = useSize<HTMLOListElement>();
  // As many names as fit (before measuring: twelve).
  const room = h > 0 ? Math.max(2, Math.floor(h / NAME_ROOM)) : 12;
  const every = Math.max(1, Math.ceil(n / room));
  const named = (i: number) =>
    i === index ||
    ((ends ? i === 0 || i === n - 1 : i % every === 0 || i === n - 1) &&
      Math.abs(i - index) * room >= n);
  // A tick per level, every few when they would merge (4 px apart at least).
  const tickEvery = h > 0 ? Math.max(1, Math.ceil((n * 4) / h)) : 1;
  const top = (i: number) => `${n > 1 ? (i / (n - 1)) * 100 : 0}%`;
  const onKeyDown = (e: React.KeyboardEvent) => {
    // Down the column is deeper: the next level.
    const key = e.key === 'ArrowDown' ? 'ArrowUp' : e.key === 'ArrowUp' ? 'ArrowDown' : e.key;
    const next = steppedIndex(key, index, n);
    if (next === null) return;
    e.preventDefault();
    if (next !== index) onIndexChange(next);
  };
  return (
    <div data-slot="depth-scale" className={cn('flex min-h-44 gap-3', className)}>
      <Slider
        // The scale follows the height it is given (a card row), not the slider's own minimum.
        className="data-[orientation=vertical]:min-h-16"
        aria-label={label}
        orientation="vertical"
        inverted
        min={0}
        max={Math.max(1, n - 1)}
        step={1}
        value={[index]}
        valueText={(i) => format(values[i] ?? 0)}
        disabled={disabled || n < 2}
        onKeyDown={onKeyDown}
        onValueChange={([i]) => {
          if (i !== undefined && i !== index) onIndexChange(i);
        }}
      />
      {/* Inset by half a thumb, as the slider places it. */}
      <ol ref={names} aria-hidden="true" className="relative my-2 min-w-0 flex-1">
        {ends &&
          values.map((_, i) =>
            i % tickEvery === 0 || i === n - 1 ? (
              <li
                key={`t${i}`}
                className="absolute start-0 h-px w-1.5 bg-muted-foreground"
                style={{ top: top(i) }}
              />
            ) : null,
          )}
        {values.map((v, i) =>
          named(i) ? (
            <li
              key={i}
              className={cn(
                'absolute -translate-y-1/2 truncate text-meta tabular-nums',
                ends ? 'start-3' : 'start-0',
                i === index ? 'text-foreground' : 'text-muted-foreground',
              )}
              style={{ top: top(i) }}>
              {format(v)}
            </li>
          ) : null,
        )}
      </ol>
    </div>
  );
}
