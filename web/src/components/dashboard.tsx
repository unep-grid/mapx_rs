// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Dashboard panel & widget cards: the bottom-end attached panel (same merged
 * surface grammar as map controls and notifications) hosting variable-sized
 * widgets from active views. Grows and retracts automatically as widgets are
 * added or removed, packing mixed sizes with CSS Grid (`grid-auto-flow: dense`).
 */
import type * as React from 'react';

import { cardClass } from '@/lib/surface';
import { cn } from '@/lib/utils';

import { panelIcons } from './icons';
import { PanelHandle } from './panel-handle';

export type DashboardLayout = 'fit' | 'half-width' | 'half-height' | 'full';
export type WidgetWidth = 'sm' | 'md' | 'lg' | 'full';
export type WidgetHeight = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'auto';

const LAYOUT_CLASS: Record<DashboardLayout, string> = {
  fit: 'max-w-[min(44rem,calc(100vw-2rem))] max-h-[min(38rem,calc(100dvh-6rem))]',
  'half-width': 'w-[min(46rem,calc(50vw-1.5rem))] max-h-[calc(100dvh-6rem)]',
  'half-height': 'w-[min(64rem,calc(100vw-2rem))] max-h-[calc(50dvh-3rem)]',
  full: 'w-[calc(100vw-2rem)] max-h-[calc(100dvh-6rem)]',
};

const WIDTH_CLASS: Record<WidgetWidth, string> = {
  sm: 'col-span-1',
  md: 'col-span-2 max-sm:col-span-1',
  lg: 'col-span-3 max-md:col-span-2 max-sm:col-span-1',
  full: 'col-span-full',
};

const HEIGHT_CLASS: Record<WidgetHeight, string> = {
  xs: 'min-h-[50px]',
  sm: 'min-h-[160px]',
  md: 'min-h-[260px]',
  lg: 'min-h-[360px]',
  xl: 'min-h-[480px]',
  auto: '',
};

export interface DashboardPanelProps {
  /** Id of the dashboard region (for aria-controls on the handle). */
  id: string;
  /** Accessible name of the dashboard panel and its handle. */
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Number of active widgets (shown as a counter on the handle when closed). */
  count: number;
  layout?: DashboardLayout;
  /** Optional header bar inside the dashboard (e.g. layout switcher or status). */
  header?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}

/**
 * Attached bottom-end dashboard panel (`PanelHandle attached above`): grows
 * and retracts with its widgets, using the same merged surface as the map
 * controls and notifications panels.
 */
export function DashboardPanel({
  id,
  label,
  open,
  onOpenChange,
  count,
  layout = 'fit',
  header,
  children,
  className,
}: DashboardPanelProps) {
  const showPanel = open && count > 0;
  return (
    <div
      data-slot="dashboard-panel"
      data-layout={layout}
      className={cn('flex flex-col-reverse items-end', className)}>
      <PanelHandle
        label={label}
        icon={panelIcons.dashboard}
        expanded={showPanel}
        attached={showPanel}
        above
        controls={id}
        count={!showPanel && count > 0 ? count : undefined}
        onClick={() => onOpenChange(!open)}
      />
      {showPanel && (
        <section
          id={id}
          aria-label={label}
          data-slot="dashboard-surface"
          className={cn(
            'flex min-w-72 flex-col gap-2.5 overflow-hidden rounded-lg rounded-ee-none bg-surface-transparent p-2.5 backdrop-blur-[2px]',
            LAYOUT_CLASS[layout],
          )}>
          {header && (
            <div className="flex shrink-0 items-center justify-between gap-2 px-1">{header}</div>
          )}
          <div
            data-slot="dashboard-grid"
            className="grid min-h-0 flex-1 grid-flow-dense grid-cols-1 gap-2.5 overflow-y-auto p-0.5 sm:grid-cols-2 lg:grid-cols-4">
            {children}
          </div>
        </section>
      )}
    </div>
  );
}

export interface WidgetCardProps {
  /** Optional widget title shown in the card header. */
  title?: React.ReactNode;
  /** Optional subtitle (e.g. selected country, zone, or units). */
  subtitle?: React.ReactNode;
  /** Optional header actions (info, menu, or close IconButtons). */
  actions?: React.ReactNode;
  /** Discrete width span in the dashboard grid. */
  width?: WidgetWidth;
  /** Discrete minimum height matching the legacy MapX widget scale. */
  height?: WidgetHeight;
  /** Optional error message shown inside the card. */
  error?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}

/**
 * One widget inside a DashboardPanel: a MapX card (`cardClass`) with optional
 * title/subtitle/actions header and a flexible body slot for charts, tables,
 * or parameter controls.
 */
export function WidgetCard({
  title,
  subtitle,
  actions,
  width = 'md',
  height = 'auto',
  error,
  children,
  className,
}: WidgetCardProps) {
  const hasHeader = Boolean(title || subtitle || actions);
  return (
    <article
      data-slot="widget-card"
      data-width={width}
      data-height={height}
      className={cn(
        cardClass,
        'flex min-w-0 flex-col gap-2 p-3.5',
        WIDTH_CLASS[width],
        HEIGHT_CLASS[height],
        className,
      )}>
      {hasHeader && (
        <header className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            {title && <h3 className="truncate text-body text-foreground">{title}</h3>}
            {subtitle && <p className="truncate text-small text-muted-foreground">{subtitle}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
        </header>
      )}
      {error ? (
        <p role="alert" className="text-small text-destructive">
          {error}
        </p>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      )}
    </article>
  );
}
