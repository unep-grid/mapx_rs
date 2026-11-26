// SPDX-License-Identifier: GPL-3.0-or-later
import { X } from 'lucide-react';
import type * as React from 'react';

import { IconButton } from '@/components/icon-button';
import { Panel } from '@/components/panel';
import { Splitter } from '@/components/splitter';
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
  children: React.ReactNode;
}

const surface = 'max-h-full min-h-0';
const body = 'min-h-0 flex-1 overflow-auto';

/**
 * A side panel of the shell. Docked: collapsible from its title, resizable
 * with the splitter on its map side. Sheet: full width under the menu bar,
 * closed with its close button or Escape.
 */
export function SidePanel({ id, side, title, sheet, open, onClose, layout, maxSize, onLayoutChange, children }: SidePanelProps) {
  const { t } = useI18n();

  if (sheet) {
    return (
      <div
        data-slot="side-sheet"
        hidden={!open}
        className="pointer-events-auto absolute inset-x-0 top-0 z-10 flex max-h-full"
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
          bodyClassName={body}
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
  const splitter = layout.collapsed ? null : (
    <Splitter
      aria-label={t('app_panel_resize', { panel: title })}
      controls={id}
      side={side === 'left' ? 'start' : 'end'}
      value={size}
      min={PANEL_MIN}
      max={maxSize}
      onValueChange={(value) => onLayoutChange({ ...layout, size: value })}
    />
  );
  return (
    <div data-slot="side-panel" data-side={side} className="pointer-events-auto flex max-h-full min-h-0 shrink-0">
      {side === 'right' && splitter}
      <Panel
        id={id}
        title={title}
        collapsible
        open={!layout.collapsed}
        onOpenChange={(isOpen) => onLayoutChange({ ...layout, collapsed: !isOpen })}
        className={surface}
        bodyClassName={body}
        style={{ width: size }}
      >
        {children}
      </Panel>
      {side === 'left' && splitter}
    </div>
  );
}
