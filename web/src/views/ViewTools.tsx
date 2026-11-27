// SPDX-License-Identifier: GPL-3.0-or-later
// Read tools of a view in the list (docs/views.md, "View tools"). The row is
// a tree item: it holds no control. The tools are a context menu of the row
// (right click, the context menu key or Shift+F10), and, on an active view,
// a few icons for the pointer (hidden from assistive technology, which has
// the menu).
import type * as React from 'react';

import { viewActionIcons } from '@/components/icons';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuTrigger } from '@/components/ui/context-menu';
import { useI18n } from '@/i18n/context';
import type { ViewItem } from './types';
import type { ToolsState } from './useViewTools';

/** The context menu of a view row; `children` is the row (the trigger). */
export function ViewMenu({
  view,
  title,
  active,
  tools,
  children,
}: {
  view: ViewItem;
  title: string;
  /** On the map: its settings apply. */
  active: boolean;
  tools: ToolsState;
  children: React.ReactElement;
}) {
  const { t } = useI18n();
  const I = viewActionIcons;
  const later = t('app_coming_soon');
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent aria-label={t('app_view_tools', { title })}>
        <ContextMenuLabel>{title}</ContextMenuLabel>
        <ContextMenuItem onSelect={() => void tools.zoom(view)}>
          <I.zoomAll aria-hidden="true" />
          {t('btn_opt_zoom_all')}
        </ContextMenuItem>
        {view.raster?.legend && (
          <ContextMenuItem onSelect={() => tools.showLegend(view)}>
            <I.legendFull aria-hidden="true" />
            {t('app_view_legend_full')}
          </ContextMenuItem>
        )}
        {active && (view.vector || view.raster) && (
          <ContextMenuItem onSelect={() => tools.showSettings(view)}>
            <I.settings aria-hidden="true" />
            {t('btn_opt_settings')}
          </ContextMenuItem>
        )}
        {view.metadataCheck && !view.metadataCheck.valid && (
          <ContextMenuItem onSelect={() => tools.showIssues(view)}>
            <I.metaIssues aria-hidden="true" />
            {t('validate_meta_modal_title')}
          </ContextMenuItem>
        )}
        <ContextMenuItem disabled title={later}>
          <I.meta aria-hidden="true" />
          {t('btn_opt_meta')}
        </ContextMenuItem>
        {view.type === 'vt' && (
          <ContextMenuItem disabled title={later}>
            <I.table aria-hidden="true" />
            {t('btn_opt_attribute_table')}
          </ContextMenuItem>
        )}
        <ContextMenuItem disabled title={later}>
          <I.share aria-hidden="true" />
          {t('btn_opt_share')}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** Pointer shortcuts on an active view: zoom, and the full legend of a raster. Not in the accessibility tree (the menu is). */
export function ViewToolIcons({ view, tools }: { view: ViewItem; tools: ToolsState }) {
  const { t } = useI18n();
  const I = viewActionIcons;
  const icon = 'inline-flex size-[25px] items-center justify-center rounded-sm text-foreground opacity-50 transition-opacity hover:opacity-100';
  return (
    // Reading the tools does not toggle the view.
    <div aria-hidden="true" className="flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()}>
      <button type="button" tabIndex={-1} onMouseDown={(e) => e.preventDefault()} title={t('btn_opt_zoom_all')} className={icon} onClick={() => void tools.zoom(view)}>
        <I.zoomAll className="size-4" />
      </button>
      {(view.vector || view.raster) && (
        <button type="button" tabIndex={-1} onMouseDown={(e) => e.preventDefault()} title={t('btn_opt_settings')} className={icon} onClick={() => tools.showSettings(view)}>
          <I.settings className="size-4" />
        </button>
      )}
      {view.raster?.legend && (
        <button type="button" tabIndex={-1} onMouseDown={(e) => e.preventDefault()} title={t('app_view_legend_full')} className={icon} onClick={() => tools.showLegend(view)}>
          <I.legendFull className="size-4" />
        </button>
      )}
    </div>
  );
}
