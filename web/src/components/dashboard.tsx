// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Dashboard panel & widget cards: the bottom-end attached panel (same merged
 * surface grammar as map controls and notifications) hosting variable-sized
 * widgets from active views. Grows and retracts automatically as widgets are
 * added or removed, packing mixed sizes with CSS Grid (`grid-auto-flow: dense`).
 */
import type * as React from 'react';
import { createContext, useContext, useState } from 'react';
import { createPortal } from 'react-dom';

import { cardClass } from '@/lib/surface';
import { cn } from '@/lib/utils';

import { panelIcons } from './icons';
import { PanelHandle } from './panel-handle';

import type { DashboardLayout, WidgetHeight, WidgetWidth } from '@/lib/dashboard-sizes';

export type { DashboardLayout, WidgetHeight, WidgetWidth };

// `--mx-dashboard-room`: the height left to the panel by what is above it
// (the shell sets it below the map controls); without it, the viewport less a margin.
// (Written out whole: Tailwind finds classes in the source text.)
const LAYOUT_CLASS: Record<DashboardLayout, string> = {
  fit: 'max-w-[min(44rem,calc(100vw-2rem))] max-h-[min(38rem,var(--mx-dashboard-room,calc(100dvh-6rem)))]',
  'half-width':
    'w-[min(46rem,calc(50vw-1.5rem))] max-h-[var(--mx-dashboard-room,calc(100dvh-6rem))]',
  'half-height':
    'w-[min(64rem,calc(100vw-2rem))] max-h-[min(calc(50dvh-3rem),var(--mx-dashboard-room,calc(100dvh-6rem)))]',
  full: 'w-[calc(100vw-2rem)] max-h-[var(--mx-dashboard-room,calc(100dvh-6rem))]',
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
 * Attached bottom-end dashboard panel: its handle merges with it as the map
 * controls do (`PanelHandle attached above`, end edge, transparent surface).
 * It grows and retracts with its widgets; without any, neither panel nor handle.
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
  if (count === 0) return null;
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
        edge="end"
        surface="transparent"
        controls={id}
        count={!showPanel && count > 0 ? count : undefined}
        onClick={() => onOpenChange(!open)}
      />
      {/* Closed, the widgets stay mounted: they live as long as their views. */}
      <section
        id={id}
        aria-label={label}
        hidden={!showPanel}
        data-slot="dashboard-surface"
        className={cn(
          'flex min-w-72 flex-col gap-2.5 overflow-hidden rounded-lg rounded-ee-none bg-surface-transparent p-2.5',
          LAYOUT_CLASS[layout],
          !showPanel && 'hidden',
        )}>
        {header && (
          <div className="flex shrink-0 items-center justify-between gap-2 px-1">{header}</div>
        )}
        <div
          data-slot="dashboard-grid"
          className="grid min-h-0 flex-1 grid-flow-dense content-start grid-cols-1 gap-2.5 overflow-y-auto p-0.5 sm:grid-cols-2 lg:grid-cols-4">
          {children}
        </div>
      </section>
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
  /** Why the widget shows nothing (not an error: e.g. not run in this version), instead of its body. */
  notice?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}

/** The end of the header of the card a widget is in (null: not in a card, or not yet drawn). */
const HeaderSlot = createContext<HTMLElement | null>(null);

/**
 * Controls a widget puts in the header of its card, after its title (a date,
 * a menu): one line for the title and them, as legacy widgets had.
 */
export function WidgetHeaderActions({ children }: { children: React.ReactNode }) {
  const slot = useContext(HeaderSlot);
  return slot ? createPortal(children, slot) : null;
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
  notice,
  children,
  className,
}: WidgetCardProps) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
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
        <header className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            {title && <h3 className="truncate text-body text-foreground">{title}</h3>}
            {subtitle && <p className="truncate text-small text-muted-foreground">{subtitle}</p>}
          </div>
          <div ref={setSlot} className="flex shrink-0 items-center gap-1 empty:hidden">
            {actions}
          </div>
        </header>
      )}
      {error ? (
        <p role="alert" className="text-small text-destructive">
          {error}
        </p>
      ) : notice ? (
        <p role="note" className="text-small text-muted-foreground">
          {notice}
        </p>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <HeaderSlot value={hasHeader ? slot : null}>{children}</HeaderSlot>
        </div>
      )}
    </article>
  );
}
