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
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type * as React from 'react';

import { Badge } from '@/components/ui/badge';
import type { ViewBadge } from '@/components/view-badge';
import type { LegendEntry } from '@/components/view-item';
import { useI18n } from '@/i18n/context';
import { isRtl } from '@/i18n/languages';
import { drawsRamp } from '@/map/cog-style';
import { cogGradient, useZartigl } from '@/map/raster-palettes';
import { notificationCenter, notify } from '@/notifications';
import { uploadManager } from '@/uploads/manager';
import { useCanPublish } from '@/uploads/UploadManagerHost';
import { cn } from '@/lib/utils';

import { vectorLegend } from '../map/vector-style';
import { viewBadges } from './badges';
import { facetCounts, type Facets, matchesFacets, NO_FACETS } from './facets';
import { dropAt, type Drop, dropMove, rowId } from './list-drag';
import {
  move,
  type Move,
  ROOT,
  sameOrder,
  type StateEntry,
  toTree,
  updateGroup,
} from './list-state';
import { GroupDialog, ListMenu, type MenuTarget } from './ListMenu';
import {
  type GroupRow,
  groupKey,
  indexViews,
  navigate,
  type NavAction,
  resolveText,
  type Row,
  searchViews,
  treeRows,
  type ViewRow,
} from './model';
import { metaKey, useViews } from './store';
import { can, viewType } from './view-types';
import { useViewTools } from './useViewTools';
import { ViewCard } from './ViewCard';
import { ViewsFilterBar } from './ViewsFilterBar';
import { DeleteViewDialog } from './ViewLifecycleDialogs';

/** Estimated heights before a row is measured: a closed card (60 px and a 10 px gap), a group header. */
const VIEW_ROW = 70;
const GROUP_ROW = 36;
/** Indent per nesting level of the list state. */
const NEST_INDENT = 12;

/** Groups folded or unfolded by the user, over the folding stored in the state. */
type Folds = ReadonlyMap<string, boolean>;

const toggled = (folds: Folds, group: string, expanded: boolean): Folds =>
  new Map(folds).set(group, !expanded);

const navClass =
  'outline-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';

export function ViewsPanel() {
  const { t, language } = useI18n();
  const badgeLabels: Record<ViewBadge, string> = {
    public: t('view_badge_public_valid'),
    issue: t('view_badge_public_not_valid'),
    shared: t('view_badge_shared'),
    temporary: t('view_badge_temp_shared'),
    local: t('view_badge_local'),
    editable: t('view_badge_editable'),
    restricted: t('view_badge_locked'),
    metadata: t('btn_opt_meta'),
    stats: t('btn_opt_stats'),
  };
  const {
    views,
    active,
    error,
    project,
    filters,
    table,
    metadata,
    list: listStore,
    temporary,
    local,
    editors,
    codeEditors,
    styleEditors,
    stylePreviews,
    reload,
  } = useViews();
  const { canPublish } = useCanPublish();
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
  const [collapsed, setCollapsed] = useState<Folds>(() => new Map());
  const [searchCollapsed, setSearchCollapsed] = useState<Folds>(() => new Map());
  const [focusKey, setFocusKey] = useState<string | null>(null);
  /** Views whose settings section is open. */
  const [settingsOpen, setSettingsOpen] = useState<ReadonlySet<string>>(() => new Set());
  /** The view asked to be deleted (a confirmation), or null. */
  const [deleting, setDeleting] = useState<{ id: string; title: string } | null>(null);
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
  const entries = useMemo(
    () => (activeOnly ? allEntries.filter((e) => on.has(e.view.id)) : allEntries),
    [allEntries, activeOnly, on],
  );
  const searched = useMemo(() => searchViews(entries, query), [entries, query]);
  const counts = useMemo(
    () =>
      facetCounts(
        searched.map((e) => e.view),
        facets,
        { project },
      ),
    [searched, facets, project],
  );
  const filtered = useMemo(
    () => searched.filter((e) => matchesFacets(e.view, facets, undefined, { project })),
    [searched, facets, project],
  );
  const listState = useSyncExternalStore(listStore.subscribe, listStore.getSnapshot);
  const tree = useMemo(
    // Groupless mode: the views flat, in their order (legacy).
    () => {
      // Local views (dropped files), then temporary views (from the catalog) first, never in the list state.
      // A view whose id the state already holds (an item kept hidden) shows there, once.
      const inState = new Set(listState.state.map((e) => e.id));
      const temp: StateEntry[] = (views ?? [])
        .filter((v) => (v.temporary || v.local) && !inState.has(v.id))
        .map((v) => ({ id: v.id, type: 'item', group: ROOT }));
      const state = listState.groupless
        ? listState.state.filter((e) => e.type === 'item').map((e) => ({ ...e, group: ROOT }))
        : listState.state;
      return toTree([...temp, ...state]);
    },
    [listState.state, listState.groupless, views],
  );
  const byId = useMemo(() => new Map(allEntries.map((e) => [e.view.id, e])), [allEntries]);
  const filtering = searching || activeOnly || facets !== NO_FACETS;
  const rows = useMemo(() => {
    const shownIds = new Set(filtered.map((e) => e.view.id));
    // While searching, matching groups start open; otherwise the stored folding, then the user's.
    const isFolded = (id: string, stored: boolean) =>
      searching ? (folded.get(id) ?? false) : (folded.get(id) ?? stored);
    const all = treeRows(tree, byId, shownIds, isFolded, filtering);
    // The list failed: only the local and temporary views (the provider adds them for this caller only), no group or view of a list that may be another caller's.
    return error
      ? all.filter(
          (r) =>
            r.kind === 'view' &&
            (r.entry.view.local !== undefined || r.entry.view.temporary === true),
        )
      : all;
  }, [tree, byId, filtered, folded, searching, filtering, error]);
  const shown = filtered.length;
  /** The order can change: not on a filtered or groupless list (positions would be ambiguous). */
  const canReorder = !filtering && !listState.groupless;
  /** What changed in the order, said (a live region). */
  const [notice, setNotice] = useState('');
  /** The group whose settings dialog is open (one dialog, outside the virtualised rows). */
  const [editing, setEditing] = useState<string | null>(null);
  /** A pointer pressed on a row, a drag once it moved past the threshold. */
  const press = useRef<{
    id: string;
    key: string;
    pointer: number;
    y0: number;
    y: number;
    moved: boolean;
    cancelled?: boolean;
  } | null>(null);
  const [dragging, setDragging] = useState<{ key: string; drop: Drop | null } | null>(null);
  const suppressClick = useRef(false);
  /** A row moved by the keyboard: scrolled into view once drawn. */
  const scrollTo = useRef<string | null>(null);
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
  // Ramps of the hosted rasters on the map: the zartigl palettes, loaded once one is on.
  const zartigl = useZartigl((views ?? []).some((v) => v.type === 'vr' && on.has(v.id)));
  const rampNumber = useMemo(
    () => new Intl.NumberFormat(language, { maximumSignificantDigits: 4 }),
    [language],
  );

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

  const latestRows = useRef(rows);
  useLayoutEffect(() => {
    latestRows.current = rows;
  });

  const navElement = (index: number) =>
    listRef.current?.querySelector<HTMLElement>(`[data-index="${index}"] [data-nav]`) ?? null;

  // A row that was not rendered yet gets focus once it is.
  useLayoutEffect(() => {
    if (scrollTo.current) {
      const at = rows.findIndex((r) => r.key === scrollTo.current);
      scrollTo.current = null;
      if (at >= 0) virtualizer.scrollToIndex(at, { align: 'auto' });
    }
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    navElement(focusIndex)?.focus();
  });

  /** The drop under a pointer at `clientY`. */
  const dropUnder = (clientY: number): Drop | null => {
    const list = listRef.current;
    if (!list) return null;
    const drop = dropAt(
      rows,
      virtualizer.getVirtualItems(),
      clientY - list.getBoundingClientRect().top,
    );
    // Temporary views are not in the list state: nothing lands next to them.
    const at = drop ? rows[drop.index] : undefined;
    return at && isTemporary(at) ? null : drop;
  };

  // While dragging near an edge of the list, it scrolls (and the drop follows).
  const draggingNow = dragging !== null;
  useEffect(() => {
    if (!draggingNow) return;
    let frame = 0;
    const step = () => {
      const p = press.current;
      const box = scrollRef.current?.getBoundingClientRect();
      if (p && box && scrollRef.current) {
        const edge = 40;
        const by =
          p.y < box.top + edge
            ? -(box.top + edge - p.y) / 4
            : p.y > box.bottom - edge
              ? (p.y - box.bottom + edge) / 4
              : 0;
        if (by !== 0) {
          scrollRef.current.scrollTop += by;
          setDragging({ key: p.key, drop: dropUnder(p.y) });
        }
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one loop per drag; it reads the latest pointer from the ref.
  }, [draggingNow]);

  const endDrag = () => {
    press.current = null;
    setDragging(null);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!canReorder || e.button !== 0 || !e.isPrimary || !(e.target instanceof Element)) return;
    const at = e.target.closest<HTMLElement>('[data-nav]')?.closest<HTMLElement>('[data-index]');
    const row = at ? rows[Number(at.dataset.index)] : undefined;
    if (!row || isTemporary(row)) return;
    press.current = {
      id: rowId(row),
      key: row.key,
      pointer: e.pointerId,
      y0: e.clientY,
      y: e.clientY,
      moved: false,
    };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const p = press.current;
    if (!p || e.pointerId !== p.pointer || p.cancelled) return;
    p.y = e.clientY;
    if (!p.moved) {
      if (Math.abs(e.clientY - p.y0) < 6) return;
      p.moved = true;
      listRef.current?.setPointerCapture(e.pointerId);
    }
    e.preventDefault();
    setDragging({ key: p.key, drop: dropUnder(e.clientY) });
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const p = press.current;
    if (!p || e.pointerId !== p.pointer) return;
    endDrag();
    if (!p.moved) return;
    // The click that ends a drag (dispatched right after) is not a toggle.
    suppressClick.current = true;
    setTimeout(() => (suppressClick.current = false), 0);
    if (p.cancelled) return;
    const drop = dropUnder(e.clientY);
    const next = drop ? dropMove(listState.state, rows, p.id, drop) : null;
    if (!next) return;
    listStore.apply(() => next);
    setNotice(t('app_list_moved', { title: titleOf(p.id) }));
  };

  /** Title of a view or a group, in the interface language. */
  const titleOf = (id: string): string => {
    const view = byId.get(id);
    if (view) return view.title;
    const group = listState.state.find((e) => e.id === id);
    return group?.type === 'group'
      ? resolveText(group.title, language).text || t('app_views_group_untitled')
      : id;
  };
  const sortText = (e: StateEntry) => titleOf(e.id);
  const sortDate = (e: StateEntry) =>
    e.type === 'group' ? (e.date ?? 0) : (byId.get(e.id)?.view.modifiedAt ?? 0);

  const moveRow = (row: Row, where: Move) => {
    const id = rowId(row);
    const next = move(listState.state, id, where);
    if (sameOrder(next, listState.state)) return;
    listStore.apply(() => next);
    scrollTo.current = row.key;
    setNotice(t(`app_list_moved_${where}`, { title: titleOf(id) }));
  };

  /** Focus back on a row (by key; the focused row for the root), rendered or once it is. */
  const focusRow = (key: string | null) => {
    // The rows now (a closed dialog may call this from an older render).
    const now = latestRows.current;
    const index = key ? now.findIndex((r) => r.key === key) : focusIndex;
    if (index < 0) return;
    const at = now[index];
    if (at) setFocusKey(at.key);
    const el = navElement(index);
    if (el) el.focus();
    else {
      pendingFocus.current = true;
      virtualizer.scrollToIndex(index, { align: 'auto' });
    }
  };

  const menu = (target: MenuTarget, child: React.ReactElement, key?: string, fixed = false) => (
    <ListMenu
      key={key}
      target={target}
      store={listStore}
      snapshot={listState}
      canReorder={canReorder && !fixed}
      text={sortText}
      date={sortDate}
      announce={setNotice}
      onEditGroup={setEditing}
      onClosed={() => focusRow(key ?? null)}>
      {child}
    </ListMenu>
  );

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
        (searching ? setSearchCollapsed : setCollapsed)((c) =>
          toggled(c, action.group, action.expanded),
        );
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
    // Types (or views) read in a later version: said, not drawn.
    const view = allEntries.find((e) => e.view.id === id)?.view;
    const notDrawn = !wasOn && view ? viewType(view.type).notDrawn?.(view) : null;
    if (notDrawn) notify({ title: t(notDrawn), history: false });
    if (wasOn) setSettingsOpen((s) => withOut(s, id));
    active.toggle(id);
    if (leaving) focusAfterLeaving(id);
  };

  /** A row leaves the list: focus to the next row (or the previous one at the end), or to the filter button when the list empties. */
  const focusAfterLeaving = (id: string) => {
    const index = rows.findIndex((r) => r.kind === 'view' && r.entry.view.id === id);
    const rest = rows.filter((r) => !(r.kind === 'view' && r.entry.view.id === id));
    if (!rest.some((r) => r.kind === 'view')) {
      setFocusKey(null);
      queueMicrotask(() => {
        // The "activated views" button, or the search box when it is disabled (no view left on).
        const button = filterRef.current;
        if (button && !button.disabled) button.focus();
        else
          button
            ?.closest('[data-slot="views-filter-bar"]')
            ?.querySelector<HTMLInputElement>('input[type="search"]')
            ?.focus();
      });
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
    // Escape cancels a drag; the pointer, still down, then ends nothing.
    if (e.key === 'Escape' && press.current?.moved && !press.current.cancelled) {
      e.preventDefault();
      press.current.cancelled = true;
      setDragging(null);
      return;
    }
    if (
      e.defaultPrevented ||
      !(e.target instanceof HTMLElement) ||
      !e.target.hasAttribute('data-nav')
    )
      return;
    const at = e.target.closest<HTMLElement>('[data-index]');
    const index = at ? Number(at.dataset.index) : focusIndex;
    // Space and Enter are the buttons' own (a click).
    if (e.key === ' ' || e.key === 'Enter') return;
    // The list menu of a row: the context menu key or Shift+F10, which not
    // every browser turns into a contextmenu event.
    if (at && (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) {
      e.preventDefault();
      const r = e.target.getBoundingClientRect();
      at.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: r.left + 40,
          clientY: r.top + r.height / 2,
        }),
      );
      return;
    }
    // Alt + Up / Down: the row moves among its siblings.
    const row = rows[index];
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && row) {
      e.preventDefault();
      if (canReorder && !isTemporary(row)) moveRow(row, e.key === 'ArrowUp' ? 'up' : 'down');
      return;
    }
    const action = navigate(rows, index, e.key, dir);
    if (!action) return;
    e.preventDefault();
    run(action);
  };

  const onSearch = (value: string) => {
    if (!searching && value.trim()) setSearchCollapsed(new Map());
    setQuery(value);
  };

  const onLegendClass = (id: string, index: number) => {
    const chosen = filters.get(id).legend;
    const next = chosen.includes(index)
      ? chosen.filter((i) => i !== index)
      : [...chosen, index].sort((a, b) => a - b);
    // Every class chosen is no filter: back to none chosen.
    filters.set(id, { legend: next.length === (legends.get(id)?.length ?? 0) ? [] : next });
  };

  const groupLabel = (row: GroupRow) =>
    resolveText(row.title, language).text || t('app_views_group_untitled');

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
      'aria-level': row.level,
      ref: virtualizer.measureElement,
      'data-dragging': dragging?.key === row.key ? '' : undefined,
      className: cn(
        'absolute inset-x-0 top-0 transition-transform duration-200 ease-out motion-reduce:transition-none',
        dragging?.key === row.key && 'opacity-50',
        dragging?.drop?.where === 'into' &&
          rows[dragging.drop.index]?.key === row.key &&
          'rounded-lg bg-highlight',
      ),
      // Nested groups indent their content.
      style: {
        transform: `translateY(${item.start}px)`,
        paddingInlineStart: `${(row.level - 1) * NEST_INDENT}px`,
      },
    }) as const;

  const renderGroup = (row: GroupRow, item: VirtualItem) =>
    menu(
      { type: 'group', id: row.id, title: groupLabel(row) },
      <div {...itemProps(row, item)} data-group={row.id} data-slot="views-group">
        <h3 className="m-0">
          <button
            type="button"
            {...navProps(row, item)}
            aria-expanded={row.expanded}
            onClick={() => {
              setFocusKey(row.key);
              run({ type: 'expand', group: row.id, expanded: !row.expanded });
            }}
            className={cn(
              'flex h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-1 text-start text-body select-none',
              navClass,
            )}>
            <ChevronDown
              aria-hidden="true"
              className={cn(
                'size-4 shrink-0 text-muted-foreground transition-transform',
                !row.expanded && '-rotate-90 rtl:rotate-90',
              )}
            />
            {row.color && (
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-full forced-color-adjust-none"
                style={{ backgroundColor: row.color }}
              />
            )}
            <span className="min-w-0 flex-1 truncate">{groupLabel(row)}</span>{' '}
            <Badge variant="secondary">{row.count}</Badge>
          </button>
        </h3>
      </div>,
      row.key,
    );

  const renderView = (row: ViewRow, item: VirtualItem) => {
    const view = row.entry.view;
    const checked = on.has(view.id);
    const cog = checked && zartigl && view.type === 'vr' ? view.cog : null;
    const rampLegend =
      cog && drawsRamp(cog) && zartigl
        ? {
            gradient: cogGradient(zartigl, cog),
            low: rampNumber.format(cog.min),
            high: rampNumber.format(cog.max),
            ...(cog.log ? { note: t('app_view_legend_log') } : {}),
          }
        : null;
    const raster = checked && !view.raster?.mirror ? view.raster : null;
    const rasterLegend =
      raster?.legend && !brokenLegends.has(raster.legend)
        ? { src: raster.legend, title: resolveText(raster.legendTitle, language).text }
        : null;
    const props = itemProps(row, item);
    return menu(
      { type: 'item', id: view.id, title: row.entry.title },
      <div
        {...props}
        data-group={row.group}
        data-slot="views-item"
        data-state={checked ? 'checked' : 'unchecked'}
        className={cn(props.className, 'py-[5px]')}>
        <ViewCard
          view={view}
          title={row.entry.title}
          titleLang={row.entry.titleLang ?? undefined}
          on={checked}
          project={project}
          badges={viewBadges(view, project)}
          badgeLabels={badgeLabels}
          legend={legends.get(view.id) ?? null}
          legendTitle={
            view.vector ? resolveText(view.vector.titleLegend, language).text : undefined
          }
          onLegendClass={(i) => onLegendClass(view.id, i)}
          rasterLegend={rasterLegend}
          rampLegend={rampLegend}
          onRasterLegendFail={() => setBrokenLegends((b) => new Set(b).add(raster?.legend ?? ''))}
          settingsOpen={settingsOpen.has(view.id)}
          onSettings={() =>
            setSettingsOpen((s) => (s.has(view.id) ? withOut(s, view.id) : new Set(s).add(view.id)))
          }
          onEdit={
            view.local || view.temporary || !project
              ? undefined
              : () => editors.open(metaKey(project, view.id))
          }
          onEditCode={
            can(view, 'editCode') && project
              ? () => codeEditors.open(metaKey(project, view.id))
              : undefined
          }
          onEditStyle={
            (viewType(view.type).vectorStyle ||
              viewType(view.type).rasterStyle ||
              viewType(view.type).zartiglStyle) &&
            project &&
            !view.local &&
            !view.temporary
              ? () => styleEditors.open(metaKey(project, view.id))
              : undefined
          }
          onToggle={() => {
            setFocusKey(row.key);
            toggleView(view.id);
          }}
          onReset={() => filters.reset(view.id)}
          onTable={() => table.open(view.id)}
          onDelete={
            view.local || view.temporary || !project
              ? undefined
              : () => setDeleting({ id: view.id, title: row.entry.title })
          }
          onMetadata={() => metadata.open(metaKey(project ?? view.projectId ?? '', view.id))}
          onRemoveTemporary={
            view.temporary
              ? () => {
                  if (on.has(view.id)) toggleView(view.id);
                  filters.reset(view.id);
                  focusAfterLeaving(view.id);
                  temporary.remove(view.id);
                  setNotice(t('app_view_temporary_removed', { title: row.entry.title }));
                }
              : undefined
          }
          onUploadLocal={
            view.local && canPublish
              ? () => {
                  const attributes = view.local?.attributes ?? [];
                  const title = row.entry.title;
                  const at = uploadManager.scope();
                  // The stored Blob is the file sent: never parsed or copied on the page.
                  void local.data(view.id).then((blob) => {
                    if (blob) uploadManager.addLocal({ id: view.id, title, blob, attributes }, at);
                    else
                      notify({
                        title: t('app_local_error_invalid_file', { file: title }),
                        level: 'error',
                      });
                  });
                }
              : undefined
          }
          onRemoveLocal={
            view.local
              ? () => {
                  if (on.has(view.id)) active.set(view.id, false);
                  setSettingsOpen((s) => withOut(s, view.id));
                  filters.reset(view.id);
                  focusAfterLeaving(view.id);
                  // Said once this browser has let it go (else it is listed again).
                  const by = notificationCenter.owner() ?? undefined;
                  void local.remove(view.id).then((removed) => {
                    const title = row.entry.title;
                    if (removed) setNotice(t('app_local_removed', { title }));
                    else
                      notify({
                        title: t('app_local_remove_failed', { title }),
                        level: 'error',
                        project: view.projectId,
                        owner: by,
                      });
                  });
                }
              : undefined
          }
          tools={tools}
          toggleProps={navProps(row, item)}
        />
      </div>,
      row.key,
      view.temporary === true || view.local !== undefined,
    );
  };

  let list: React.ReactNode;
  if (views === null) {
    list = <EmptyList>{t('search_results_loading')}</EmptyList>;
  } else if (error && rows.length === 0) {
    list = <EmptyList>{t('app_views_error')}</EmptyList>;
  } else if (rows.length === 0) {
    list = <EmptyList>{t('search_results_empty')}</EmptyList>;
  } else {
    list = menu(
      { type: 'root' },
      <div
        ref={scrollRef}
        data-slot="views-scroll"
        className="min-h-0 flex-1 overflow-auto border-t border-border bg-surface-faded px-2.5 py-1"
        // Context menus and long presses from portalled content (menus, a card's
        // dialogs) bubble here through React: never a list menu. On fields
        // and links the browser's own menu stays.
        onContextMenuCapture={stopForeign}
        onPointerDownCapture={(e) => e.pointerType === 'touch' && stopForeign(e)}>
        <div
          ref={listRef}
          id={listId}
          role="list"
          aria-label={t('btn_tab_views')}
          aria-describedby={canReorder ? `${listId}-hint` : undefined}
          className={cn('relative w-full', dragging && 'cursor-grabbing select-none')}
          style={{ height: virtualizer.getTotalSize() }}
          onKeyDown={onListKeyDown}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={endDrag}
          onLostPointerCapture={() => press.current?.moved && endDrag()}
          onClickCapture={(e) => {
            // Menus and dialogs are portalled: their clicks bubble here through React, never suppressed.
            if (
              !suppressClick.current ||
              !(e.target instanceof Node) ||
              !e.currentTarget.contains(e.target)
            )
              return;
            suppressClick.current = false;
            e.preventDefault();
            e.stopPropagation();
          }}>
          {virtualizer.getVirtualItems().map((item) => {
            const row = rows[item.index];
            if (!row) return null;
            return row.kind === 'group' ? renderGroup(row, item) : renderView(row, item);
          })}
          <DropLine drop={dragging?.drop ?? null} items={virtualizer.getVirtualItems()} />
        </div>
        <p id={`${listId}-hint`} hidden>
          {t('app_list_drag_hint')}
        </p>
      </div>,
    );
    // The project's list failed, the local views of this browser still show.
    if (error) {
      list = (
        <>
          <p
            data-slot="views-error"
            className="border-t border-border bg-surface-faded px-3 py-2 text-center text-body text-muted-foreground">
            {t('app_views_error')}
          </p>
          {list}
        </>
      );
    }
  }

  const editedGroup = editing
    ? listState.state.find((e) => e.id === editing && e.type === 'group')
    : undefined;
  return (
    <div data-slot="views-panel" className="flex min-h-0 flex-1 flex-col">
      {toolsDialog}
      {deleting && project && (
        <DeleteViewDialog
          project={project}
          view={deleting.id}
          title={deleting.title}
          open
          onOpenChange={(o) => {
            if (!o) setDeleting(null);
          }}
          onDeleted={() => {
            const id = deleting.id;
            // Off the map, its windows closed, the list read again.
            active.set(id, false);
            filters.reset(id);
            table.close(id);
            metadata.close(metaKey(project, id));
            editors.close(metaKey(project, id));
            codeEditors.close(metaKey(project, id));
            styleEditors.close(metaKey(project, id));
            stylePreviews.clear(id);
            setDeleting(null);
            reload();
          }}
        />
      )}
      {editedGroup?.type === 'group' && (
        <GroupDialog
          key={editedGroup.id}
          entry={editedGroup}
          onSave={(patch) => {
            listStore.apply((s) => updateGroup(s, editedGroup.id, patch));
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
          onClosed={() => focusRow(groupKey(editedGroup.id))}
        />
      )}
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
      <p aria-live="polite" className="sr-only">
        {notice}
      </p>
      {list}
    </div>
  );
}

/** Where a dragged row would land: a line before or after a row ("into" a group highlights it). */
function DropLine({ drop, items }: { drop: Drop | null; items: readonly VirtualItem[] }) {
  const at = drop && drop.where !== 'into' ? items.find((i) => i.index === drop.index) : undefined;
  if (!drop || !at) return null;
  const y = drop.where === 'before' ? at.start : at.start + at.size;
  return (
    <div
      aria-hidden="true"
      data-slot="views-drop"
      className="pointer-events-none absolute inset-x-0 h-0.5 -translate-y-1/2 rounded-full bg-ring"
      style={{ top: y }}
    />
  );
}

/** Stops a context menu or long press whose target is outside the list in the DOM, or a field or link. */
function stopForeign(e: React.SyntheticEvent) {
  const target = e.target;
  if (
    !(target instanceof Element) ||
    !e.currentTarget.contains(target) ||
    target.closest('input, textarea, select, a[href], [contenteditable="true"]')
  )
    e.stopPropagation();
}

/** A view added from the catalog for the session, or a local view: not in the list state, not moved. */
const isTemporary = (row: Row): boolean =>
  row.kind === 'view' && (row.entry.view.temporary === true || row.entry.view.local !== undefined);

function withOut(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
  if (!set.has(id)) return set;
  const next = new Set(set);
  next.delete(id);
  return next;
}

/** Empty or loading list, as MapX shows it: centred, large and faded, between brackets. */
function EmptyList({ children }: { children: React.ReactNode }) {
  return (
    <p
      data-slot="views-empty"
      className="flex flex-1 justify-center border-t border-border bg-surface-faded p-12 text-center text-title text-muted-foreground">
      <span aria-hidden="true">[&nbsp;</span>
      <span>{children}</span>
      <span aria-hidden="true">&nbsp;]</span>
    </p>
  );
}
