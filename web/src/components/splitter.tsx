// SPDX-License-Identifier: GPL-3.0-or-later
import { FoldHorizontal, UnfoldHorizontal } from 'lucide-react';
import { Direction } from 'radix-ui';
import { useRef, useState } from 'react';
import type * as React from 'react';

import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

import { IconButton } from './icon-button';

export interface SplitterProps
  extends Omit<React.ComponentProps<'div'>, 'role' | 'aria-label' | 'aria-valuenow' | 'aria-controls' | 'children'> {
  /** Accessible name, e.g. "Resize Project's views". */
  'aria-label': string;
  /** id of the pane whose size the splitter sets. */
  controls: string;
  /** Pane size in CSS pixels. */
  value: number;
  min: number;
  max: number;
  onValueChange: (value: number) => void;
  /** Where the pane lies, in reading order: before (start) or after (end) the splitter. */
  side: 'start' | 'end';
  /** Pixels per arrow key; Shift moves four steps. */
  step?: number;
}

/**
 * Vertical window splitter (WAI-ARIA separator pattern): drag it, or focus it
 * and use the arrow keys (Home and End for the smallest and largest size).
 * The hit area is 24 px wide; the visible grip is a thin bar.
 */
export function Splitter({
  controls,
  value,
  min,
  max,
  onValueChange,
  side,
  step = 16,
  className,
  ...props
}: SplitterProps) {
  const dir = Direction.useDirection();
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; value: number } | null>(null);
  // The pane is on the physical left when it comes first in an LTR layout
  // or last in an RTL one; moving right then grows it.
  const sign = (side === 'start') === (dir !== 'rtl') ? 1 : -1;
  const clamp = (v: number) => Math.round(Math.min(max, Math.max(min, v)));
  const set = (v: number) => {
    const next = clamp(v);
    if (next !== value) onValueChange(next);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const amount = step * (e.shiftKey ? 4 : 1);
    if (e.key === 'ArrowRight') set(value + sign * amount);
    else if (e.key === 'ArrowLeft') set(value - sign * amount);
    else if (e.key === 'Home') set(min);
    else if (e.key === 'End') set(max);
    else return;
    e.preventDefault();
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, value };
    setDragging(true);
    e.preventDefault();
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current) set(drag.current.value + sign * (e.clientX - drag.current.x));
  };
  const end = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  return (
    <div
      data-slot="splitter"
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-controls={controls}
      data-dragging={dragging ? '' : undefined}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      className={cn(
        'flex w-6 shrink-0 cursor-col-resize touch-none items-center justify-center rounded-md select-none',
        // The grip: a thin bar drawn by ::before, so states style one element.
        "before:h-10 before:w-1.5 before:rounded-full before:border before:border-input before:bg-muted before:transition-colors before:content-['']",
        'hover:before:bg-accent',
        'active:before:border-ring active:before:bg-ring data-[dragging]:before:border-ring data-[dragging]:before:bg-ring',
        'focus-visible:before:border-ring',
        focusRing,
        className,
      )}
      {...props}
    />
  );
}

export interface SplitterButtonsProps {
  /** id of the pane whose size the buttons set. */
  controls: string;
  value: number;
  min: number;
  max: number;
  onValueChange: (value: number) => void;
  /** Pixels per click. */
  step?: number;
  narrowerLabel: string;
  widerLabel: string;
}

/**
 * Narrower and wider buttons: the single-pointer alternative to dragging a
 * splitter (WCAG 2.5.7), for a panel header.
 */
export function SplitterButtons({ controls, value, min, max, onValueChange, step = 64, narrowerLabel, widerLabel }: SplitterButtonsProps) {
  return (
    <>
      <IconButton
        aria-label={narrowerLabel}
        aria-controls={controls}
        size="sm"
        disabled={value <= min}
        onClick={() => onValueChange(Math.max(min, value - step))}
      >
        <FoldHorizontal />
      </IconButton>
      <IconButton
        aria-label={widerLabel}
        aria-controls={controls}
        size="sm"
        disabled={value >= max}
        onClick={() => onValueChange(Math.min(max, value + step))}
      >
        <UnfoldHorizontal />
      </IconButton>
    </>
  );
}
