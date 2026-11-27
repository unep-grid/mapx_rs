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
import { type LegendEntry, type ViewBadge, ViewItem, ViewLegendImage, ViewLegendRows, ViewSection } from '@/components/view-item';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/i18n/context';
import { isRtl } from '@/i18n/languages';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

import { facetCounts, type Facets, matchesFacets, NO_FACETS } from './facets';
import { flattenRows, type GroupRow, groupKey, groupViews, indexViews, navigate, type NavAction, OTHER, resolveText, type Row, searchViews, type ViewRow } from './model';
import { vectorLegend } from '../map/vector-style';
import { viewBadges } from './badges';
import { useViewTools } from './useViewTools';
import { ViewMenu, ViewToolIcons } from './ViewTools';
import { useViews } from './store';
import { ViewsFilterBar } from './ViewsFilterBar';

/** Row heights in CSS pixels: a view card (60 px, as MapX, and a 10 px gap), a group header. */
const VIEW_ROW = 70;
const GROUP_ROW = 36;
/** Legend of an active vector view, inside its row: every class (rows of 27 px), a label and spacing above. */
const LEGEND_ROW = 27;
const LEGEND_HEAD = 36;

function legendHeight(n: number): number {
  return n === 0 ? 0 : LEGEND_HEAD + n * LEGEND_ROW;
}

/** Legend image of an active raster view: at most this tall, a caption above. */
const LEGEND_IMAGE = 120;
const LEGEND_IMAGE_ROW = LEGEND_HEAD + 24 + LEGEND_IMAGE;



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
  const badgeLabels: Record<ViewBadge, string> = {
    public: t('view_badge_public_valid'),
    issue: t('view_badge_public_not_valid'),
    shared: t('view_badge_shared'),
    editable: t('view_badge_editable'),
    restricted: t('view_badge_locked'),
    metadata: t('btn_opt_meta'),
    stats: t('btn_opt_stats'),
  };
  const { views, active, error, project, filters } = useViews();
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

  const [tools, toolsDialog] = useViewTools();
  const hintId = `${useId()}-tools-hint`;

  // Legend images that did not load (a source down, a URL gone): not shown.
  const [brokenLegends, setBrokenLegends] = useState<ReadonlySet<string>>(new Set());

  // Legends of the active vector views, in the interface language.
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
    estimateSize: (i) => {
      const row = rows[i];
      if (row?.kind !== 'view') return GROUP_ROW;
      const v = row.entry.view;
      if (on.has(v.id) && v.raster?.legend && !v.raster.mirror && !brokenLegends.has(v.raster.legend)) return VIEW_ROW + LEGEND_IMAGE_ROW;
      return VIEW_ROW + legendHeight(legends.get(v.id)?.length ?? 0);
    },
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

  // Rows grow and shrink with the legends of the views turned on and off.
  useLayoutEffect(() => {
    virtualizer.measure();
  }, [legends, on, brokenLegends, virtualizer]);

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
    // Story maps and custom code views read in a later version (M6): said, not drawn.
    const view = allEntries.find((e) => e.view.id === id)?.view;
    if (!on.has(id) && (view?.type === 'sm' || view?.type === 'cc')) toast({ title: t(view.type === 'sm' ? 'app_view_story_later' : 'app_view_code_later') });
    if (!on.has(id) && view?.raster?.mirror) toast({ title: t('app_view_mirror_later') });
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
    // Keys of the tools menu (a portal) bubble here through React: not the tree's.
    if (e.defaultPrevented || !(e.target instanceof Node) || !e.currentTarget.contains(e.target)) return;
    const at = (e.target as HTMLElement).closest<HTMLElement>('[data-index]');
    const index = at ? Number(at.dataset.index) : focusIndex;
    // The tools of a view (its context menu): the context menu key or
    // Shift+F10, which not every browser turns into a contextmenu event.
    if (at?.dataset.viewId && (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) {
      e.preventDefault();
      const r = at.getBoundingClientRect();
      at.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 40, clientY: r.top + r.height / 2 }));
      return;
    }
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
    const legend = legends.get(row.entry.view.id);
    const raster = checked && !row.entry.view.raster?.mirror ? row.entry.view.raster : null;
    const rasterLegend = raster?.legend && !brokenLegends.has(raster.legend) ? raster : null;
    const legendTitle = rasterLegend ? resolveText(rasterLegend.legendTitle, language).text : '';
    const legendId = `${baseId}-legend-${item.index}`;
    const titleId = `${baseId}-title-${item.index}`;
    const badgesId = `${baseId}-badges-${item.index}`;
    const typeId = `${baseId}-type-${item.index}`;
    const view = row.entry.view;
    const issues = view.metadataCheck && !view.metadataCheck.valid;
    const state = checked ? 'checked' : 'unchecked';
    const title = (
      <span lang={row.entry.titleLang ?? undefined} dir="auto">
        {row.entry.title}
      </span>
    );
    return (
      <Tooltip key={row.key} open={tip === row.key} onOpenChange={(open) => setTip(open && clipped(item.index) ? row.key : null)}>
        <ViewMenu view={row.entry.view} title={row.entry.title} active={checked} tools={tools}>
        <TooltipTrigger asChild>
          <div
            {...rowProps(row, item)}
            aria-checked={checked}
            // Named by its title and type; described by its badges, its legend and the tools hint.
            aria-labelledby={`${titleId} ${typeId}`}
            aria-describedby={[badgesId, legend || rasterLegend?.legend ? legendId : null, hintId].filter(Boolean).join(' ')}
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
              titleId={titleId}
              badges={viewBadges(view, project)}
              badgeLabels={badgeLabels}
              badgesId={badgesId}
              onBadge={issues ? { issue: () => tools.showIssues(view) } : undefined}
              className={cn('h-full', legend || rasterLegend?.legend ? 'justify-start' : 'justify-center')}
              actions={checked ? <ViewToolIcons view={row.entry.view} tools={tools} /> : undefined}
            >
              {/* Outside the row name: the row describes itself with it (aria-describedby). */}
              {legend && (
                // Reading the legend does not toggle the view.
                <div aria-hidden="true" onClick={(e) => e.stopPropagation()}>
                  <ViewSection label={t('fold_view_legend')}>
                    <ViewLegendRows id={legendId} entries={legend} />
                  </ViewSection>
                </div>
              )}
              {rasterLegend?.legend && (
                // Reading the legend does not toggle the view.
                <div aria-hidden="true" onClick={(e) => e.stopPropagation()}>
                  <ViewSection label={t('fold_view_legend')}>
                    <ViewLegendImage
                      id={legendId}
                      src={rasterLegend.legend}
                      alt={legendTitle || t('fold_view_legend')}
                      title={legendTitle || undefined}
                      height={LEGEND_IMAGE}
                      onFail={() => setBrokenLegends((b) => new Set(b).add(rasterLegend.legend ?? ''))}
                    />
                  </ViewSection>
                </div>
              )}
            </ViewItem>{' '}
            <span id={typeId} className="sr-only">{t(row.entry.view.type)}</span>
          </div>
        </TooltipTrigger>
        </ViewMenu>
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
    list = <EmptyList>{t('search_results_loading')}</EmptyList>;
  } else if (error) {
    list = <EmptyList>{t('app_views_error')}</EmptyList>;
  } else if (rows.length === 0) {
    list = <EmptyList>{t('search_results_empty')}</EmptyList>;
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
      <span id={hintId} hidden>
        {t('app_view_tools_hint')}
      </span>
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
          controls={rows.length > 0 ? treeId : undefined}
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
