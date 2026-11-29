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

export interface PanelHandleProps extends Omit<React.ComponentProps<'button'>, 'aria-label' | 'children'> {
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
  /** Attached, the panel opens above the handle (bottom corners: notifications), on the solid surface. */
  above?: boolean;
  /** A job runs: a turning ring around the handle (still in reduced motion). */
  busy?: boolean;
  /** Said with the name while busy (the ring alone is not read). */
  busyLabel?: string;
}

const panelHandleClass = cn(
  'relative inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-background text-foreground shadow-sm transition-colors',
  // Inverted on hover, as the MapX panel buttons (mx_modifiers.css).
  'hover:bg-foreground hover:text-background',
  focusRing,
);

export function PanelHandle({ label, icon: Icon, expanded, controls, count, attached, above, busy, busyLabel, className, type = 'button', ...props }: PanelHandleProps) {
  const merged = attached && expanded;
  return (
    <button
      type={type}
      data-slot="panel-handle"
      // A shown counter is part of the name (WCAG 2.5.3, label in name).
      aria-label={[label, count ? (count > 99 ? '99+' : String(count)) : null, busy && busyLabel ? busyLabel : null].filter(Boolean).join(', ')}
      title={label}
      aria-expanded={expanded}
      aria-controls={controls}
      data-attached={merged ? (above ? 'above' : 'true') : undefined}
      className={cn(
        panelHandleClass,
        // Merged: the panel surface; hover fades the icon instead of inverting the shape.
        merged && 'shadow-none hover:text-foreground hover:[&_svg]:opacity-70',
        // Above (notifications): it opens over the side panel too, on the solid surface.
        merged && (above ? 'rounded-t-none bg-background hover:bg-background' : 'rounded-b-none bg-surface-transparent hover:bg-surface-transparent'),
        className,
      )}
      {...props}
    >
      <Icon aria-hidden="true" className="size-5" />
      {busy && (
        <span
          aria-hidden="true"
          data-slot="panel-handle-busy"
          className="pointer-events-none absolute inset-0.5 animate-spin rounded-lg border-2 border-transparent border-t-primary motion-reduce:animate-none motion-reduce:border-dashed motion-reduce:border-primary"
        />
      )}
      {count !== undefined && count > 0 && (
        <span
          aria-hidden="true"
          className="absolute -end-1 -top-1 inline-flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-meta text-destructive-foreground"
        >
          {count > 99 ? '99+' : count}
        </span>
      )}
    </button>
  );
}
