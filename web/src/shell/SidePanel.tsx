// SPDX-License-Identifier: GPL-3.0-or-later
import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type * as React from 'react';

import { IconButton } from '@/components/icon-button';
import { Panel } from '@/components/panel';
import { Splitter, SplitterButtons } from '@/components/splitter';
import { useI18n } from '@/i18n/context';
import { cn } from '@/lib/utils';

import { PANEL_MIN, type PanelLayout, type PanelSide } from './layout';

export interface SidePanelProps {
  id: string;
  side: PanelSide;
  title: string;
  /** Sheet over the map (narrow screens) instead of a docked, resizable panel. */
  sheet: boolean;
  /** Sheet mode: whether this sheet is the open one. */
  open: boolean;
  onClose: () => void;
  layout: PanelLayout;
  /** Largest size the viewport allows now. */
  maxSize: number;
  onLayoutChange: (layout: PanelLayout) => void;
  /** Extra classes for the body, e.g. a content that scrolls by itself. */
  bodyClassName?: string;
  children: React.ReactNode;
}

const surface = 'max-h-full min-h-0';
const body = 'min-h-0 flex-1 overflow-auto';

/**
 * A side panel of the shell. Docked: collapsible from its title, resizable
 * with the splitter on its map side. Sheet: full width under the menu bar,
 * focused when opened, closed with its close button or Escape.
 */
export function SidePanel({ id, side, title, sheet, open, onClose, layout, maxSize, onLayoutChange, bodyClassName, children }: SidePanelProps) {
  const { t } = useI18n();
  const sheetRef = useRef<HTMLDivElement>(null);
  const sheetOpen = sheet && open;

  // An opened sheet takes focus, so Escape and Tab start inside it; closing
  // returns focus to the toggle (Shell).
  useEffect(() => {
    if (sheetOpen) sheetRef.current?.focus();
  }, [sheetOpen]);

  if (sheet) {
    return (
      <div
        ref={sheetRef}
        tabIndex={-1}
        data-slot="side-sheet"
        hidden={!open}
        className="pointer-events-auto absolute inset-x-0 top-0 z-10 flex max-h-full rounded-lg outline-none"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <Panel
          id={id}
          title={title}
          className={cn('w-full', surface)}
          bodyClassName={cn(body, bodyClassName)}
          actions={
            <IconButton aria-label={t('btn_close')} size="sm" onClick={onClose}>
              <X />
            </IconButton>
          }
        >
          {children}
        </Panel>
      </div>
    );
  }

  const size = Math.min(layout.size, maxSize);
  const resize = (value: number) => onLayoutChange({ ...layout, size: value });
  const splitter = layout.collapsed ? null : (
    <Splitter
      aria-label={t('app_panel_resize', { panel: title })}
      controls={id}
      side={side === 'left' ? 'start' : 'end'}
      value={size}
      min={PANEL_MIN}
      max={maxSize}
      onValueChange={resize}
    />
  );
  // Single-pointer alternative to dragging the splitter (WCAG 2.5.7).
  const buttons = layout.collapsed ? null : (
    <SplitterButtons
      controls={id}
      value={size}
      min={PANEL_MIN}
      max={maxSize}
      onValueChange={resize}
      narrowerLabel={t('app_panel_narrower', { panel: title })}
      widerLabel={t('app_panel_wider', { panel: title })}
    />
  );
  return (
    <div data-slot="side-panel" data-side={side} className="pointer-events-auto flex max-h-full min-h-0 shrink-0">
      {side === 'right' && splitter}
      <Panel
        id={id}
        title={title}
        collapsible
        actions={buttons}
        open={!layout.collapsed}
        onOpenChange={(isOpen) => onLayoutChange({ ...layout, collapsed: !isOpen })}
        className={surface}
        bodyClassName={cn(body, bodyClassName)}
        style={{ width: size }}
      >
        {children}
      </Panel>
      {side === 'left' && splitter}
    </div>
  );
}
