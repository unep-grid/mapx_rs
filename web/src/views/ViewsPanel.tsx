// SPDX-License-Identifier: GPL-3.0-or-later
// The views list of the left panel (docs/views.md): search by title, groups
// by category, a card per view (ViewCard.tsx) holding its toggle and, on
// the map, its legend, description, actions and settings. A list of cards,
// virtualised: only the rows in view (plus the focused one) are in the DOM,
// so positions are given with aria-setsize / aria-posinset. Rows are
// measured, not estimated: a card opens without moving what is above.
//
// Keyboard: the group buttons and view toggles form one roving tab stop
// (arrows, Home, End; Left and Right fold groups); Tab from a toggle enters
// its open card.
import { defaultRangeExtractor, useVirtualizer, type VirtualItem } from '@tanstack/react-virtual';
import { ChevronDown } from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type * as React from 'react';

import { Badge } from '@/components/ui/badge';
import type { LegendEntry, ViewBadge } from '@/components/view-item';
import { useI18n } from '@/i18n/context';
import { isRtl } from '@/i18n/languages';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

import { vectorLegend } from '../map/vector-style';
import { viewBadges } from './badges';
import { facetCounts, type Facets, matchesFacets, NO_FACETS } from './facets';
import { flattenRows, type GroupRow, groupKey, groupViews, indexViews, navigate, type NavAction, OTHER, resolveText, type Row, searchViews, type ViewRow } from './model';
import { metaKey, useViews } from './store';
import { useViewTools } from './useViewTools';
import { ViewCard } from './ViewCard';
import { ViewsFilterBar } from './ViewsFilterBar';

/** Estimated heights before a row is measured: a closed card (60 px and a 10 px gap), a group header. */
const VIEW_ROW = 70;
const GROUP_ROW = 36;

type Collapsed = ReadonlySet<string>;

const toggled = (set: Collapsed, group: string, expanded: boolean): Collapsed => {
  const next = new Set(set);
  if (expanded) next.delete(group);
  else next.add(group);
  return next;
};

const navClass = 'outline-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';

export function ViewsPanel() {
  const { t, language } = useI18n();
  const badgeLabels: Record<ViewBadge, string> = {
    public: t('view_badge_public_valid'),
    issue: t('view_badge_public_not_valid'),
    shared: t('view_badge_shared'),
    editable: t('view_badge_editable'),
    restricted: t('view_badge_locked'),
    metadata: t('btn_opt_meta'),
    stats: t('btn_opt_stats'),
  };
  const { views, active, error, project, filters, table, metadata } = useViews();
  const filterStates = useSyncExternalStore(filters.subscribe, filters.getSnapshot);
  const activeIds = useSyncExternalStore(active.subscribe, active.getSnapshot);
  const on = useMemo(() => new Set(activeIds), [activeIds]);
  const [query, setQuery] = useState('');
  /** "Filter activated views": only the views on the map. */
  const [activeOnly, setActiveOnly] = useState(false);
  /** Picked facets (Filters panel): type and access. */
  const [facets, setFacets] = useState<Facets>(NO_FACETS);
  // Folded groups: the user's choice, and a separate one while searching
  // (every group with a match starts open), dropped when the query clears.
  const [collapsed, setCollapsed] = useState<Collapsed>(() => new Set());
  const [searchCollapsed, setSearchCollapsed] = useState<Collapsed>(() => new Set());
  const [focusKey, setFocusKey] = useState<string | null>(null);
  /** Views whose settings section is open. */
  const [settingsOpen, setSettingsOpen] = useState<ReadonlySet<string>>(() => new Set());
  // Legend images that did not load (a source down, a URL gone): not shown.
  const [brokenLegends, setBrokenLegends] = useState<ReadonlySet<string>>(new Set());
  const baseId = useId();
  const listId = `${baseId}-list`;
  const scrollRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef(false);
  const filterRef = useRef<HTMLButtonElement>(null);
  const [tools, toolsDialog] = useViewTools();

  const searching = query.trim() !== '';
  const folded = searching ? searchCollapsed : collapsed;
  const allEntries = useMemo(() => (views ? indexViews(views, language) : []), [views, language]);
  const entries = useMemo(() => (activeOnly ? allEntries.filter((e) => on.has(e.view.id)) : allEntries), [allEntries, activeOnly, on]);
  const searched = useMemo(() => searchViews(entries, query), [entries, query]);
  const counts = useMemo(() => facetCounts(searched.map((e) => e.view), facets), [searched, facets]);
  const filtered = useMemo(() => searched.filter((e) => matchesFacets(e.view, facets)), [searched, facets]);
  const groups = useMemo(() => groupViews(filtered, '', language), [filtered, language]);
  const rows = useMemo(() => flattenRows(groups, folded), [groups, folded]);
  const shown = useMemo(() => groups.reduce((n, g) => n + g.entries.length, 0), [groups]);
  const found = rows.findIndex((r) => r.key === focusKey);
  /** The row holding the single tab stop (roving tabindex). */
  const focusIndex = found >= 0 ? found : 0;
  const dir = isRtl(language) ? 'rtl' : 'ltr';

  // Legends of the active vector views, in the interface language, with the classes left out.
  const legends = useMemo(() => {
    const out = new Map<string, LegendEntry[]>();
    for (const v of views ?? []) {
      if (!on.has(v.id) || !v.vector) continue;
      const chosen = filterStates.get(v.id)?.legend ?? [];
      const items = vectorLegend(v.vector).map((item, i) => ({
        label: resolveText(item.label, language).text || item.value,
        swatch: item.fill,
        outline: item.border,
        shape: item.geometry,
        off: chosen.length > 0 && !chosen.includes(i),
      }));
      if (items.length > 0) out.set(v.id, items);
    }
    return out;
  }, [views, on, language, filterStates]);

  // eslint-disable-next-line react-hooks/incompatible-library -- the virtualiser keeps its own state; nothing memoises its results.
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (rows[i]?.kind === 'view' ? VIEW_ROW : GROUP_ROW),
    getItemKey: (i) => rows[i]?.key ?? i,
    overscan: 6,
    // Also render the focused row, so focus survives scrolling it away.
    rangeExtractor: (range) => {
      const indexes = new Set(defaultRangeExtractor(range));
      if (focusIndex < range.count) indexes.add(focusIndex);
      return [...indexes].sort((a, b) => a - b);
    },
  });

  const navElement = (index: number) => listRef.current?.querySelector<HTMLElement>(`[data-index="${index}"] [data-nav]`) ?? null;

  // A row that was not rendered yet gets focus once it is.
  useLayoutEffect(() => {
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    navElement(focusIndex)?.focus();
  });

  const run = (action: NavAction) => {
    switch (action.type) {
      case 'focus': {
        const row = rows[action.index];
        if (!row) return;
        setFocusKey(row.key);
        const el = navElement(action.index);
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
   * Toggles a view. Switched off, it forgets its filters and closes its
   * settings. Under "Filter activated views" a view switched off leaves the
   * list: focus moves to the next row (or the previous one at the end), or
   * to the filter button when the list empties.
   */
  const toggleView = (id: string) => {
    const wasOn = on.has(id);
    const leaving = activeOnly && wasOn;
    // Story maps and custom code views read in a later version (M6): said, not drawn.
    const view = allEntries.find((e) => e.view.id === id)?.view;
    if (!wasOn && (view?.type === 'sm' || view?.type === 'cc')) toast({ title: t(view.type === 'sm' ? 'app_view_story_later' : 'app_view_code_later') });
    if (!wasOn && view?.raster?.mirror) toast({ title: t('app_view_mirror_later') });
    if (wasOn) setSettingsOpen((s) => withOut(s, id));
    active.toggle(id);
    if (!leaving) return;
    const index = rows.findIndex((r) => r.kind === 'view' && r.entry.view.id === id);
    const rest = rows.filter((r) => !(r.kind === 'view' && r.entry.view.id === id));
    if (!rest.some((r) => r.kind === 'view')) {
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

  /** Arrow keys on the roving tab stops only: keys inside an open card are its controls'. */
  const onListKeyDown = (e: React.KeyboardEvent) => {
    if (e.defaultPrevented || !(e.target instanceof HTMLElement) || !e.target.hasAttribute('data-nav')) return;
    const at = e.target.closest<HTMLElement>('[data-index]');
    const index = at ? Number(at.dataset.index) : focusIndex;
    // Space and Enter are the buttons' own (a click).
    if (e.key === ' ' || e.key === 'Enter') return;
    const action = navigate(rows, index, e.key, dir);
    if (!action) return;
    e.preventDefault();
    run(action);
  };

  const onSearch = (value: string) => {
    if (!searching && value.trim()) setSearchCollapsed(new Set());
    setQuery(value);
  };

  const onLegendClass = (id: string, index: number) => {
    const chosen = filters.get(id).legend;
    const next = chosen.includes(index) ? chosen.filter((i) => i !== index) : [...chosen, index].sort((a, b) => a - b);
    // Every class chosen is no filter: back to none chosen.
    filters.set(id, { legend: next.length === (legends.get(id)?.length ?? 0) ? [] : next });
  };

  const groupLabel = (id: string) => (id === OTHER ? t('app_views_other') : id);

  const navProps = (row: Row, item: VirtualItem) => ({
    'data-nav': row.key,
    tabIndex: item.index === focusIndex ? 0 : -1,
    onFocus: () => setFocusKey(row.key),
  });

  // Positions among siblings: groups among groups, views within their group.
  const itemProps = (row: Row, item: VirtualItem) =>
    ({
      role: 'listitem',
      'data-index': item.index,
      'aria-setsize': row.setsize,
      'aria-posinset': row.posinset,
      ref: virtualizer.measureElement,
      className: 'absolute inset-x-0 top-0',
      style: { transform: `translateY(${item.start}px)` },
    }) as const;

  const renderGroup = (row: GroupRow, item: VirtualItem) => (
    <div key={row.key} {...itemProps(row, item)} data-group={row.id} data-slot="views-group">
      <h3 className="m-0">
        <button
          type="button"
          {...navProps(row, item)}
          aria-expanded={row.expanded}
          onClick={() => {
            setFocusKey(row.key);
            run({ type: 'expand', group: row.id, expanded: !row.expanded });
          }}
          className={cn('flex h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-1 text-start text-body select-none', navClass)}
        >
          <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 text-muted-foreground transition-transform', !row.expanded && '-rotate-90 rtl:rotate-90')} />
          <span className="min-w-0 flex-1 truncate">{groupLabel(row.id)}</span> <Badge variant="secondary">{row.count}</Badge>
        </button>
      </h3>
    </div>
  );

  const renderView = (row: ViewRow, item: VirtualItem) => {
    const view = row.entry.view;
    const checked = on.has(view.id);
    const raster = checked && !view.raster?.mirror ? view.raster : null;
    const rasterLegend =
      raster?.legend && !brokenLegends.has(raster.legend) ? { src: raster.legend, title: resolveText(raster.legendTitle, language).text } : null;
    return (
      <div key={row.key} {...itemProps(row, item)} data-group={row.group} data-slot="views-item" data-state={checked ? 'checked' : 'unchecked'} className="absolute inset-x-0 top-0 py-[5px]">
        <ViewCard
          view={view}
          title={row.entry.title}
          titleLang={row.entry.titleLang ?? undefined}
          on={checked}
          project={project}
          badges={viewBadges(view, project)}
          badgeLabels={badgeLabels}
          legend={legends.get(view.id) ?? null}
          onLegendClass={(i) => onLegendClass(view.id, i)}
          rasterLegend={rasterLegend}
          onRasterLegendFail={() => setBrokenLegends((b) => new Set(b).add(raster?.legend ?? ''))}
          settingsOpen={settingsOpen.has(view.id)}
          onSettings={() => setSettingsOpen((s) => (s.has(view.id) ? withOut(s, view.id) : new Set(s).add(view.id)))}
          onToggle={() => {
            setFocusKey(row.key);
            toggleView(view.id);
          }}
          onReset={() => filters.reset(view.id)}
          onTable={() => table.open(view.id)}
          onMetadata={() => metadata.open(metaKey(project ?? view.projectId ?? '', view.id))}
          tools={tools}
          toggleProps={navProps(row, item)}
        />
      </div>
    );
  };

  let list: React.ReactNode;
  if (views === null) {
    list = <EmptyList>{t('search_results_loading')}</EmptyList>;
  } else if (error) {
    list = <EmptyList>{t('app_views_error')}</EmptyList>;
  } else if (rows.length === 0) {
    list = <EmptyList>{t('search_results_empty')}</EmptyList>;
  } else {
    list = (
      <div ref={scrollRef} data-slot="views-scroll" className="min-h-0 flex-1 overflow-auto border-t border-border bg-surface-faded px-2.5 py-1">
        <div
          ref={listRef}
          id={listId}
          role="list"
          aria-label={t('btn_tab_views')}
          className="relative w-full"
          style={{ height: virtualizer.getTotalSize() }}
          onKeyDown={onListKeyDown}
        >
          {virtualizer.getVirtualItems().map((item) => {
            const row = rows[item.index];
            if (!row) return null;
            return row.kind === 'group' ? renderGroup(row, item) : renderView(row, item);
          })}
        </div>
      </div>
    );
  }

  return (
    <div data-slot="views-panel" className="flex min-h-0 flex-1 flex-col">
      {toolsDialog}
      <div className="p-2.5">
        <ViewsFilterBar
          query={query}
          onQueryChange={onSearch}
          onQueryKeyDown={(e) => {
            if (e.key === 'ArrowDown' && rows.length > 0) {
              e.preventDefault();
              run({ type: 'focus', index: focusIndex });
            }
          }}
          controls={rows.length > 0 ? listId : undefined}
          activeOnly={activeOnly}
          anyActive={on.size > 0}
          onActiveOnlyChange={setActiveOnly}
          activeOnlyRef={filterRef}
          facets={facets}
          onFacetsChange={setFacets}
          counts={counts}
          shown={shown}
          total={views?.length ?? 0}
        />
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

function withOut(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
  if (!set.has(id)) return set;
  const next = new Set(set);
  next.delete(id);
  return next;
}

/** Empty or loading list, as MapX shows it: centred, large and faded, between brackets. */
function EmptyList({ children }: { children: React.ReactNode }) {
  return (
    <p data-slot="views-empty" className="flex flex-1 justify-center border-t border-border bg-surface-faded p-12 text-center text-title text-muted-foreground">
      <span aria-hidden="true">[&nbsp;</span>
      <span>{children}</span>
      <span aria-hidden="true">&nbsp;]</span>
    </p>
  );
}
