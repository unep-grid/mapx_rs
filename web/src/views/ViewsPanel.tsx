// SPDX-License-Identifier: GPL-3.0-or-later
// The views list of the left panel (docs/views.md): search by title, groups
// by category, a toggle per view. A WAI-ARIA tree, virtualised: only the rows
// in view (plus the focused one) are in the DOM, so positions are given with
// aria-level / aria-setsize / aria-posinset.
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual';
import { ChevronDown } from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { switchClass, switchThumbClass } from '@/components/ui/switch';
import { useI18n } from '@/i18n/context';
import { isRtl } from '@/i18n/languages';
import { cn } from '@/lib/utils';

import { flattenRows, type GroupRow, groupKey, groupViews, indexViews, navigate, type NavAction, OTHER, type Row, type ViewRow } from './model';
import { useViews } from './store';

/** Row height in CSS pixels: a 24 px target and more (WCAG 2.5.8). */
const ROW = 40;

const rowClass = cn(
  'absolute inset-x-0 top-0 flex cursor-pointer items-center gap-2 rounded-md px-1 text-body select-none',
  'hover:bg-accent hover:text-accent-foreground',
  // Inset outline: the scroll container would clip an offset one.
  'outline-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
);

export function ViewsPanel() {
  const { t, language } = useI18n();
  const { views, active } = useViews();
  const activeIds = useSyncExternalStore(active.subscribe, active.getSnapshot);
  const on = useMemo(() => new Set(activeIds), [activeIds]);
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const baseId = useId();
  const treeId = `${baseId}-tree`;
  const scrollRef = useRef<HTMLDivElement>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef(false);

  const entries = useMemo(() => (views ? indexViews(views, language) : []), [views, language]);
  const groups = useMemo(() => groupViews(entries, query, language), [entries, query, language]);
  const rows = useMemo(() => flattenRows(groups, collapsed), [groups, collapsed]);
  const shown = useMemo(() => groups.reduce((n, g) => n + g.entries.length, 0), [groups]);
  const found = rows.findIndex((r) => r.key === focusKey);
  /** The row holding the single tab stop (roving tabindex). */
  const focusIndex = found >= 0 ? found : 0;
  const dir = isRtl(language) ? 'rtl' : 'ltr';

  // eslint-disable-next-line react-hooks/incompatible-library -- the virtualiser keeps its own state; nothing memoises its results.
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW,
    getItemKey: (i) => rows[i]?.key ?? i,
    overscan: 6,
    // The focused row stays in the DOM when scrolled away, so focus survives.
    rangeExtractor: (range) => {
      const indexes = defaultRangeExtractor(range);
      if (focusIndex < range.count && !indexes.includes(focusIndex)) {
        indexes.push(focusIndex);
        indexes.sort((a, b) => a - b);
      }
      return indexes;
    },
  });

  // Move DOM focus after the row it goes to is rendered.
  useLayoutEffect(() => {
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    treeRef.current?.querySelector<HTMLElement>(`[data-index="${focusIndex}"]`)?.focus();
  });

  const run = (action: NavAction) => {
    switch (action.type) {
      case 'focus': {
        const row = rows[action.index];
        if (!row) return;
        setFocusKey(row.key);
        pendingFocus.current = true;
        virtualizer.scrollToIndex(action.index, { align: 'auto' });
        return;
      }
      case 'expand':
        setFocusKey(groupKey(action.group));
        setCollapsed((c) => {
          const next = new Set(c);
          if (action.expanded) next.delete(action.group);
          else next.add(action.group);
          return next;
        });
        return;
      case 'toggle':
        active.toggle(action.id);
        return;
    }
  };

  const onTreeKeyDown = (e: React.KeyboardEvent) => {
    const at = (e.target as HTMLElement).closest<HTMLElement>('[data-index]');
    const index = at ? Number(at.dataset.index) : focusIndex;
    const action = navigate(rows, index, e.key, dir);
    if (!action) return;
    e.preventDefault();
    run(action);
  };

  const onRowClick = (row: Row) => {
    setFocusKey(row.key);
    if (row.kind === 'view') active.toggle(row.entry.view.id);
    else run({ type: 'expand', group: row.id, expanded: !row.expanded });
  };

  const groupLabel = (id: string) => (id === OTHER ? t('app_views_other') : id);

  // Rows are named by their content (title, then count or type), so the
  // visible label is the accessible name (WCAG 2.5.3). The space keeps the
  // parts apart in the name; flex layout does not draw it.
  const renderGroup = (row: GroupRow) => (
    <>
      <ChevronDown
        aria-hidden="true"
        className={cn('size-4 shrink-0 text-muted-foreground transition-transform', !row.expanded && '-rotate-90 rtl:rotate-90')}
      />
      <span className="min-w-0 flex-1 truncate font-medium">{groupLabel(row.id)}</span>{' '}
      <Badge variant="secondary">{row.count}</Badge>
    </>
  );

  const renderView = (row: ViewRow) => {
    const checked = on.has(row.entry.view.id);
    const state = checked ? 'checked' : 'unchecked';
    return (
      <>
        <span lang={row.entry.titleLang ?? undefined} dir="auto" title={row.entry.title} className="min-w-0 flex-1 truncate">
          {row.entry.title}
        </span>{' '}
        <Badge variant="outline">{t(row.entry.view.type)}</Badge>
        {/* The row is the control (aria-checked); this only draws the state. */}
        <span aria-hidden="true" data-slot="switch" data-state={state} className={switchClass}>
          <span data-state={state} className={switchThumbClass} />
        </span>
      </>
    );
  };

  let list: React.ReactNode;
  if (views === null) {
    list = <p className="text-small text-muted-foreground">{t('search_results_loading')}</p>;
  } else if (rows.length === 0) {
    list = <p className="text-small text-muted-foreground">{t('search_results_empty')}</p>;
  } else {
    list = (
      <div ref={scrollRef} data-slot="views-scroll" className="min-h-0 flex-1 overflow-auto">
        <div
          ref={treeRef}
          id={treeId}
          role="tree"
          aria-label={t('btn_tab_views')}
          className="relative w-full"
          style={{ height: virtualizer.getTotalSize() }}
          onKeyDown={onTreeKeyDown}
        >
          {virtualizer.getVirtualItems().map((item) => {
            const row = rows[item.index];
            if (!row) return null;
            const common = {
              role: 'treeitem',
              'data-index': item.index,
              tabIndex: item.index === focusIndex ? 0 : -1,
              'aria-level': row.level,
              'aria-setsize': row.setsize,
              'aria-posinset': row.posinset,
              style: { height: item.size, transform: `translateY(${item.start}px)` },
              onFocus: () => setFocusKey(row.key),
              onClick: () => onRowClick(row),
            } as const;
            return row.kind === 'group' ? (
              <div key={row.key} {...common} aria-expanded={row.expanded} data-slot="views-group" className={rowClass}>
                {renderGroup(row)}
              </div>
            ) : (
              <div
                key={row.key}
                {...common}
                aria-checked={on.has(row.entry.view.id)}
               
                data-view-id={row.entry.view.id}
                data-slot="views-item"
                className={cn(rowClass, 'ps-6')}
              >
                {renderView(row)}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div data-slot="views-panel" className="flex min-h-0 flex-1 flex-col gap-2">
      <Input
        type="search"
        aria-label={t('app_views_search')}
        aria-controls={rows.length > 0 ? treeId : undefined}
        placeholder={t('view_filter_input')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && rows.length > 0) {
            e.preventDefault();
            run({ type: 'focus', index: focusIndex });
          }
        }}
      />
      {views !== null && (
        <p aria-live="polite" className="text-meta text-muted-foreground">
          {t('app_views_count', { count: shown, total: views.length })}
        </p>
      )}
      {list}
    </div>
  );
}
