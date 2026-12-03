// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Panel handle (board 05): a 40 px rounded square that shows or hides one
 * floating panel. It carries the open state (aria-expanded) and points at
 * the panel it controls.
 */
import type * as React from 'react';

import { focusRing } from '@/lib/focus';
import { cn } from '@/lib/utils';

import type { LucideIcon } from './icons';

export interface PanelHandleProps extends Omit<
  React.ComponentProps<'button'>,
  'aria-label' | 'children'
> {
  label: string;
  icon: LucideIcon;
  /** Whether the controlled panel is shown. */
  expanded: boolean;
  /** Id of the controlled panel. */
  controls: string;
  /** Optional counter (notifications). */
  count?: number;
  /**
   * Open, the handle merges with its panel: same surface, no gap, square
   * bottom, and a curved join on its inner side (index.css).
   */
  attached?: boolean;
  /** Attached, the panel opens above the handle (bottom corners: notifications, dashboard). */
  above?: boolean;
  /**
   * The side of the map the handle sits on; the join is on the other side.
   * Default: start above (notifications), end below (controls).
   */
  edge?: 'start' | 'end';
  /**
   * The surface it merges with: the panel's. Default: solid above
   * (notifications open over the side panel), transparent below (controls).
   */
  surface?: 'solid' | 'transparent';
}

const panelHandleClass = cn(
  'relative inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-background text-foreground shadow-sm transition-colors',
  // Inverted on hover, as the MapX panel buttons (mx_modifiers.css).
  'hover:bg-foreground hover:text-background',
  focusRing,
);

export function PanelHandle({
  label,
  icon: Icon,
  expanded,
  controls,
  count,
  attached,
  above,
  edge = above ? 'start' : 'end',
  surface = above ? 'solid' : 'transparent',
  className,
  type = 'button',
  ...props
}: PanelHandleProps) {
  const merged = attached && expanded;
  const solid = surface === 'solid';
  return (
    <button
      type={type}
      data-slot="panel-handle"
      // A shown counter is part of the name (WCAG 2.5.3, label in name).
      aria-label={[label, count ? (count > 99 ? '99+' : String(count)) : null]
        .filter(Boolean)
        .join(', ')}
      title={label}
      aria-expanded={expanded}
      aria-controls={controls}
      data-attached={merged ? (above ? 'above' : 'true') : undefined}
      data-edge={merged ? edge : undefined}
      data-surface={merged ? surface : undefined}
      className={cn(
        panelHandleClass,
        // Merged: the panel surface; hover fades the icon instead of inverting the shape.
        merged && 'shadow-none hover:text-foreground hover:[&_svg]:opacity-70',
        merged && (above ? 'rounded-t-none' : 'rounded-b-none'),
        merged &&
          (solid
            ? 'bg-background hover:bg-background'
            : 'bg-surface-transparent hover:bg-surface-transparent'),
        className,
      )}
      {...props}>
      <Icon aria-hidden="true" className="size-5" />
      {count !== undefined && count > 0 && (
        <span
          aria-hidden="true"
          className="absolute -end-1 -top-1 inline-flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-meta text-destructive-foreground">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </button>
  );
}
