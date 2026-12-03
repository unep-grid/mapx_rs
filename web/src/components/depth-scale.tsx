// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Depth scale: a vertical slider over the levels of a depth axis, the
 * surface at the top. Levels are evenly spaced (they thicken with depth: a
 * metric scale would crush the surface ones), each named beside the track;
 * past twelve levels, every few are named, and the chosen one always. The
 * arrow keys move one level, Page Up / Page Down a tenth, Home / End to the
 * ends. Its value reads as the depth with its unit.
 */
import type * as React from 'react';

import { Slider } from '@/components/ui/slider';
import { cn } from '@/lib/utils';

import { steppedIndex } from './timeline';

/** Levels named at most. */
const NAMED_MAX = 12;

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
  className?: string;
}

export function DepthScale({
  values,
  index,
  onIndexChange,
  format,
  label,
  disabled,
  className,
}: DepthScaleProps) {
  const n = values.length;
  const every = Math.max(1, Math.ceil(n / NAMED_MAX));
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
      <ol aria-hidden="true" className="relative my-2 min-w-0 flex-1">
        {values.map((v, i) =>
          i % every === 0 || i === index || i === n - 1 ? (
            <li
              key={i}
              className={cn(
                'absolute start-0 -translate-y-1/2 truncate text-meta tabular-nums',
                i === index ? 'text-foreground' : 'text-muted-foreground',
              )}
              style={{ top: `${n > 1 ? (i / (n - 1)) * 100 : 0}%` }}>
              {format(v)}
            </li>
          ) : null,
        )}
      </ol>
    </div>
  );
}
