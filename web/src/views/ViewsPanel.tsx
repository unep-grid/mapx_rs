// SPDX-License-Identifier: GPL-3.0-or-later
// The views list of the left panel (docs/views.md): search by title, groups
// by category, a toggle per view. A WAI-ARIA tree, virtualised: only the rows
// in view (plus the focused one and the headers of rendered views) are in the
// DOM, so positions are given with aria-level / aria-setsize / aria-posinset,
// and each group header owns (aria-owns) the `group` holding its rendered views.
import { defaultRangeExtractor, useVirtualizer, type VirtualItem } from '@tanstack/react-virtual';
import { ChevronDown } from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { type ViewBadge, ViewItem } from '@/components/view-item';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/i18n/context';
import { isRtl } from '@/i18n/languages';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

import { flattenRows, type GroupRow, groupKey, groupViews, indexViews, navigate, type NavAction, OTHER, type Row, type ViewRow } from './model';
import { useViews } from './store';

/** Row heights in CSS pixels: a view card (60 px, as MapX, and a 10 px gap), a group header. */
const VIEW_ROW = 70;
const GROUP_ROW = 36;

const NO_BADGE_LABELS: Record<ViewBadge, string> = {
  public: '',
  shared: '',
  metadata: '',
  issue: '',
  restricted: '',
  stats: '',
};

/** MapX filter bar button (mx_base.css): grows, radius 10, contrast on hover and when on, with a tick below. */
const filterButton = cn(
  'relative flex grow items-center justify-center gap-1 rounded-lg p-[5px] text-body text-foreground hover:bg-surface-contrast disabled:opacity-50',
  'aria-pressed:bg-surface-contrast aria-pressed:after:absolute aria-pressed:after:top-full aria-pressed:after:left-[calc(50%-5px)] aria-pressed:after:border-x-[5px] aria-pressed:after:border-t-[5px] aria-pressed:after:border-x-transparent aria-pressed:after:border-t-surface-contrast',
  'forced-colors:aria-pressed:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'
);

const rowClass = cn(
  'absolute inset-x-0 top-0 flex cursor-pointer items-center gap-2 rounded-lg px-1 text-body select-none',
  // Inset outline: the scroll container would clip an offset one.
  'outline-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
);

type Collapsed = ReadonlySet<string>;

const toggled = (set: Collapsed, group: string, expanded: boolean): Collapsed => {
  const next = new Set(set);
  if (expanded) next.delete(group);
  else next.add(group);
  return next;
};

export function ViewsPanel() {
  const { t, language } = useI18n();
  const { views, active } = useViews();
  const activeIds = useSyncExternalStore(active.subscribe, active.getSnapshot);
  const on = useMemo(() => new Set(activeIds), [activeIds]);
  const [query, setQuery] = useState('');
  /** "Filter activated views": only the views on the map. */
  const [activeOnly, setActiveOnly] = useState(false);
  // Folded groups: the user's choice, and a separate one while searching
  // (every group with a match starts open), dropped when the query clears.
  const [collapsed, setCollapsed] = useState<Collapsed>(() => new Set());
  const [searchCollapsed, setSearchCollapsed] = useState<Collapsed>(() => new Set());
  const [focusKey, setFocusKey] = useState<string | null>(null);
  /** View row whose clipped title shows in a tooltip. */
  const [tip, setTip] = useState<string | null>(null);
  const baseId = useId();
  const treeId = `${baseId}-tree`;
  const scrollRef = useRef<HTMLDivElement>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef(false);
  const filterRef = useRef<HTMLButtonElement>(null);

  const searching = query.trim() !== '';
  const folded = searching ? searchCollapsed : collapsed;
  const allEntries = useMemo(() => (views ? indexViews(views, language) : []), [views, language]);
  const entries = useMemo(() => (activeOnly ? allEntries.filter((e) => on.has(e.view.id)) : allEntries), [allEntries, activeOnly, on]);
  const groups = useMemo(() => groupViews(entries, query, language), [entries, query, language]);
  const rows = useMemo(() => flattenRows(groups, folded), [groups, folded]);
  const shown = useMemo(() => groups.reduce((n, g) => n + g.entries.length, 0), [groups]);
  const found = rows.findIndex((r) => r.key === focusKey);
  /** The row holding the single tab stop (roving tabindex). */
  const focusIndex = found >= 0 ? found : 0;
  const dir = isRtl(language) ? 'rtl' : 'ltr';

  // eslint-disable-next-line react-hooks/incompatible-library -- the virtualiser keeps its own state; nothing memoises its results.
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (rows[i]?.kind === 'view' ? VIEW_ROW : GROUP_ROW),
    getItemKey: (i) => rows[i]?.key ?? i,
    overscan: 6,
    // Also render the focused row, so focus survives scrolling it away, and
    // the header of every rendered view, so each view has its parent.
    rangeExtractor: (range) => {
      const indexes = new Set(defaultRangeExtractor(range));
      if (focusIndex < range.count) indexes.add(focusIndex);
      for (const i of [...indexes]) {
        const row = rows[i];
        if (row?.kind === 'view') indexes.add(row.parent);
      }
      return [...indexes].sort((a, b) => a - b);
    },
  });

  const rowElement = (index: number) => treeRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`) ?? null;

  // A row that was not rendered yet gets focus once it is.
  useLayoutEffect(() => {
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    rowElement(focusIndex)?.focus();
  });

  const run = (action: NavAction) => {
    switch (action.type) {
      case 'focus': {
        const row = rows[action.index];
        if (!row) return;
        setFocusKey(row.key);
        const el = rowElement(action.index);
        if (el) el.focus();
        else pendingFocus.current = true;
        virtualizer.scrollToIndex(action.index, { align: 'auto' });
        return;
      }
      case 'expand':
        setFocusKey(groupKey(action.group));
        (searching ? setSearchCollapsed : setCollapsed)((c) => toggled(c, action.group, action.expanded));
        return;
      case 'toggle':
        toggleView(action.id);
        return;
    }
  };

  /**
   * Toggles a view. Under "Filter activated views" a view switched off leaves
   * the list: focus moves to the next row (or the previous one at the end), or
   * to the filter button when the list empties.
   */
  const toggleView = (id: string) => {
    const leaving = activeOnly && on.has(id);
    active.toggle(id);
    if (!leaving) return;
    const index = rows.findIndex((r) => r.kind === 'view' && r.entry.view.id === id);
    const rest = rows.filter((r) => !(r.kind === 'view' && r.entry.view.id === id));
    const views = rest.filter((r) => r.kind === 'view');
    if (views.length === 0) {
      setFocusKey(null);
      queueMicrotask(() => filterRef.current?.focus());
      return;
    }
    const next = rest[Math.min(index, rest.length - 1)];
    if (next) {
      setFocusKey(next.key);
      pendingFocus.current = true;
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
    if (row.kind === 'view') toggleView(row.entry.view.id);
    else run({ type: 'expand', group: row.id, expanded: !row.expanded });
  };

  const onSearch = (value: string) => {
    if (!searching && value.trim()) setSearchCollapsed(new Set());
    setQuery(value);
  };

  /** Whether the title of view row `index` is cut by its width. */
  const clipped = (index: number): boolean => {
    const title = rowElement(index)?.querySelector<HTMLElement>('[data-slot="view-title"]');
    return title ? title.scrollWidth > title.clientWidth || title.scrollHeight > title.clientHeight : false;
  };

  const groupLabel = (id: string) => (id === OTHER ? t('app_views_other') : id);

  const rowProps = (row: Row, item: VirtualItem) =>
    ({
      role: 'treeitem',
      'data-index': item.index,
      tabIndex: item.index === focusIndex ? 0 : -1,
      'aria-level': row.level,
      'aria-setsize': row.setsize,
      'aria-posinset': row.posinset,
      style: { height: item.size, transform: `translateY(${item.start}px)` },
      onFocus: () => setFocusKey(row.key),
      onClick: () => onRowClick(row),
    } as const);

  // A header owns its views (aria-owns), whose names would then join its own
  // name from content: it is named by its label instead, the same visible text.
  const renderGroup = (row: GroupRow, item: VirtualItem, owns: string | undefined) => {
    const labelId = `${baseId}-l${item.index}`;
    return (
      <div
        key={row.key}
        {...rowProps(row, item)}
        aria-expanded={row.expanded}
        aria-labelledby={labelId}
        aria-owns={owns}
        data-group={row.id}
        data-slot="views-group"
        className={rowClass}
      >
        <ChevronDown
          aria-hidden="true"
          className={cn('size-4 shrink-0 text-muted-foreground transition-transform', !row.expanded && '-rotate-90 rtl:rotate-90')}
        />
        <span id={labelId} className="flex min-w-0 flex-1 items-center gap-2">
          <span className="min-w-0 flex-1 truncate">{groupLabel(row.id)}</span> <Badge variant="secondary">{row.count}</Badge>
        </span>
      </div>
    );
  };

  // Views are named by their content (title, then type), so the visible label
  // is the accessible name (WCAG 2.5.3); the space keeps the parts apart in the
  // name, flex layout does not draw it. A clipped title shows in full in a
  // tooltip on focus or hover.
  const renderView = (row: ViewRow, item: VirtualItem) => {
    const checked = on.has(row.entry.view.id);
    const state = checked ? 'checked' : 'unchecked';
    const title = (
      <span lang={row.entry.titleLang ?? undefined} dir="auto">
        {row.entry.title}
      </span>
    );
    return (
      <Tooltip key={row.key} open={tip === row.key} onOpenChange={(open) => setTip(open && clipped(item.index) ? row.key : null)}>
        <TooltipTrigger asChild>
          <div
            {...rowProps(row, item)}
            aria-checked={checked}
            data-view-id={row.entry.view.id}
            data-group={row.group}
            data-slot="views-item"
            data-state={state}
            className={cn(rowClass, 'py-[5px]')}
          >
            {/* The row is the control (aria-checked); the card only draws the state. */}
            <ViewItem
              kind={row.entry.view.type}
              on={checked}
              title={row.entry.title}
              titleLang={row.entry.titleLang ?? undefined}
              titleClassName="line-clamp-2"
              badgeLabels={NO_BADGE_LABELS}
              className="h-full justify-center"
            />{' '}
            <span className="sr-only">{t(row.entry.view.type)}</span>
          </div>
        </TooltipTrigger>
        <TooltipContent side="bottom" align="start">
          {title}
        </TooltipContent>
      </Tooltip>
    );
  };

  /** Headers, each followed by a `group` with its rendered views. */
  const renderRows = (): React.ReactNode[] => {
    const items = virtualizer.getVirtualItems();
    const out: React.ReactNode[] = [];
    let i = 0;
    while (i < items.length) {
      const item = items[i] as VirtualItem;
      const row = rows[item.index];
      i += 1;
      // A view always follows its header (rangeExtractor); skip defensively.
      if (row?.kind !== 'group') continue;
      const leaves: [ViewRow, VirtualItem][] = [];
      for (; i < items.length; i += 1) {
        const next = items[i] as VirtualItem;
        const leaf = rows[next.index];
        if (leaf?.kind !== 'view' || leaf.parent !== item.index) break;
        leaves.push([leaf, next]);
      }
      const groupId = `${baseId}-g${item.index}`;
      out.push(renderGroup(row, item, leaves.length > 0 ? groupId : undefined));
      if (leaves.length > 0) {
        out.push(
          <div key={`${row.key}/views`} id={groupId} role="group" data-slot="views-group-items">
            {leaves.map(([leaf, at]) => renderView(leaf, at))}
          </div>
        );
      }
    }
    return out;
  };

  let list: React.ReactNode;
  if (views === null) {
    list = <p className="text-small text-muted-foreground">{t('search_results_loading')}</p>;
  } else if (rows.length === 0) {
    list = <p className="text-small text-muted-foreground">{t('search_results_empty')}</p>;
  } else {
    list = (
      <div ref={scrollRef} data-slot="views-scroll" className="min-h-0 flex-1 overflow-auto border-t border-border bg-surface-faded px-2.5 py-1">
        <div
          ref={treeRef}
          id={treeId}
          role="tree"
          aria-label={t('btn_tab_views')}
          // Several views can be on the map at once.
          aria-multiselectable="true"
          className="relative w-full"
          style={{ height: virtualizer.getTotalSize() }}
          onKeyDown={onTreeKeyDown}
        >
          {renderRows()}
        </div>
      </div>
    );
  }

  return (
    <div data-slot="views-panel" className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col p-2.5">
        <Input
          type="search"
          aria-label={t('view_filter_input')}
          aria-controls={rows.length > 0 ? treeId : undefined}
          placeholder={t('view_filter_input')}
          value={query}
          onChange={(e) => onSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && rows.length > 0) {
              e.preventDefault();
              run({ type: 'focus', index: focusIndex });
            }
          }}
        />
        <div className="mt-2.5 mb-[5px] flex flex-wrap justify-evenly gap-2.5">
          <button
            ref={filterRef}
            type="button"
            aria-pressed={activeOnly}
            className={cn(filterButton, 'bg-surface-accent')}
            onClick={() => setActiveOnly((a) => !a)}
          >
            {t('btn_filter_checked')}
          </button>
          <button type="button" className={filterButton} onClick={() => toast({ title: t('app_coming_soon') })}>
            {t('btn_filter_show_panel')}
            <span className="text-muted-foreground">
              ( {shown} / {views?.length ?? 0} )
            </span>
          </button>
        </div>
      </div>
      {views !== null && (
        <p aria-live="polite" className="sr-only">
          {t('app_views_count', { count: shown, total: views.length })}
        </p>
      )}
      {list}
    </div>
  );
}
