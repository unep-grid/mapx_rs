// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Map controls (boards 03, 05): 40 px circle buttons in a two-column group
 * floating at the top right of the map. A filled circle is an active toggle.
 */
import type * as React from 'react';

import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

import type { LucideIcon } from './icons';

export interface MapControlButtonProps extends Omit<
  React.ComponentProps<'button'>,
  'aria-label' | 'children'
> {
  /** Accessible name and tooltip. */
  label: string;
  icon: LucideIcon;
  /** Toggle state: filled when true. Omit for a plain action. */
  pressed?: boolean;
}

const mapControlClass = cn(
  'inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-background text-foreground shadow-sm transition-colors',
  'hover:bg-accent disabled:pointer-events-none disabled:opacity-50',
  // Filled = active toggle (board 03). In forced colors the fill is dropped:
  // a pressed control keeps a thicker border, a resting one a thin border.
  'border border-transparent aria-pressed:border-current aria-pressed:bg-foreground aria-pressed:text-background',
  'forced-colors:border-current forced-colors:aria-pressed:border-[3px]',
  focusRing,
);

export function MapControlButton({
  label,
  icon: Icon,
  pressed,
  className,
  type = 'button',
  ...props
}: MapControlButtonProps) {
  return (
    <button
      type={type}
      data-slot="map-control"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      className={cn(mapControlClass, className)}
      {...props}>
      <Icon aria-hidden="true" className="size-4" />
    </button>
  );
}

export interface ControlGroupProps extends React.ComponentProps<'div'> {
  /** Accessible name of the group. */
  label: string;
}

/** Two columns of controls, 120 px wide, padding 10, gap 5 (board 05). */
export function ControlGroup({ label, className, ...props }: ControlGroupProps) {
  return (
    <div
      role="group"
      aria-label={label}
      data-slot="control-group"
      className={cn(
        'grid w-[120px] grid-cols-[40px_40px] justify-center gap-[5px] rounded-lg bg-surface-transparent p-[10px]',
        className,
      )}
      {...props}
    />
  );
}
