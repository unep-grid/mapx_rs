// SPDX-License-Identifier: GPL-3.0-or-later
// The Catalog tab (docs/search.md; board 08 "Catalog search", legacy search
// panel): public views of every public project, searched as you type, and
// filtered as legacy: the temporal range, keywords, GEMET terms, places
// (regions, countries) and view types, each value with its count. A result
// is a card: title and description with the matches underlined, its actions
// (direct link, metadata, its project), its keywords, places and type (a
// click filters by one, again removes it) and its first and last year.
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type * as React from 'react';

import { FacetGroup, FacetOption } from '@/components/facets';
import { catalogIcons } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { useI18n } from '@/i18n/context';
import { isMessageKey } from '@/i18n/translate';
import { cardClass, cardPadding } from '@/lib/surface';
import { cn } from '@/lib/utils';
import { PROJECT_PARAM } from '@/projects/store';
import { useOptionalProjectStore } from '@/projects/store';
import { notificationCenter, notify } from '@/notifications';
import { decodeView } from '@/views/decode';
import { fetchProjectView } from '@/views/source';
import { metaKey, useViews } from '@/views/store';

import {
  activeFilters,
  type CatalogFacets,
  type CatalogFilters,
  type CatalogHit,
  type FacetKey,
  isRegion,
  marked,
  NO_FILTERS,
  searchCatalog,
  toggled,
  unmarked,
} from './catalog';

const PAGE = 20;
/** Legacy temporal range. */
const YEAR_MIN = 1950;
const YEAR_MAX = new Date().getFullYear();
/** Keywords shown on a card before "more". */
const CARD_KEYWORDS = 8;
const NO_FACETS: CatalogFacets = { types: {}, keywords: {}, gemet: {}, places: {} };

/** A marked text: its matches in `<mark>` (React elements, never HTML). */
function Marked({ text }: { text: string }) {
  return (
    <>
      {marked(text).map(([part, hit], i) =>
        hit ? (
          <mark
            key={i}
            className="bg-transparent text-inherit underline decoration-link decoration-2 underline-offset-4">
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

/** The direct link of a view (legacy "Direct link"): its project with the view on. */
export function directLink(project: string, view: string): string {
  const url = new URL(window.location.pathname, window.location.origin);
  url.searchParams.set(PROJECT_PARAM, project);
  url.searchParams.set('viewsOpen', view);
  return url.toString();
}

export function CatalogTab() {
  const { t, language } = useI18n();
  const { metadata, active, temporary, views, project } = useViews();
  const activeIds = useSyncExternalStore(active.subscribe, active.getSnapshot);
  /** Views being fetched to be activated. */
  const [adding, setAdding] = useState<ReadonlySet<string>>(() => new Set());

  /**
   * Legacy "Activate this view": on the map, in the list of the open
   * project, as a temporary view when it is not one of the project's (read
   * in the project: the API allows a view of the catalog there); off again.
   */
  const activate = async (hit: CatalogHit) => {
    // Who acted: the answer is theirs even if someone else signs in meanwhile.
    const by = notificationCenter.owner() ?? undefined;
    if (!project) return;
    if (activeIds.includes(hit.id)) {
      active.set(hit.id, false);
      return;
    }
    if (views?.some((v) => v.id === hit.id)) {
      active.set(hit.id, true);
      return;
    }
    setAdding((s) => new Set(s).add(hit.id));
    const view = decodeView(await fetchProjectView(project, hit.id).catch(() => null));
    setAdding((s) => {
      const next = new Set(s);
      next.delete(hit.id);
      return next;
    });
    if (!view) {
      notify({ title: t('app_catalog_activate_failed'), level: 'error', project, owner: by });
      return;
    }
    // Another project shown meanwhile: not added there.
    if (!temporary.add(project, view)) return;
    active.set(view.id, true);
    notify({
      title: t('app_catalog_added_temporarily', { title: unmarked(hit.title) }),
      level: 'success',
      project,
      owner: by,
    });
  };
  const projects = useOptionalProjectStore();
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<CatalogFilters>(NO_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [hits, setHits] = useState<CatalogHit[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  /** Where the next page starts (the server's count, revoked hits included). */
  const [next, setNext] = useState(0);
  const [facets, setFacets] = useState<CatalogFacets>(NO_FACETS);
  /** Names of the places met so far, in the language. */
  const [names, setNames] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<'idle' | 'loading' | 'failed'>('loading');
  const [more, setMore] = useState(false);
  /** The query the shown results answer: "Show more" only extends those. */
  const [shownKey, setShownKey] = useState('');
  const moreAbort = useRef<AbortController | null>(null);
  const key = JSON.stringify([query.trim(), filters, language]);
  const latest = useRef(0);
  const panelId = useId();
  const on = activeFilters(filters);

  // As you type or filter (a quarter of a second after the last change), from the first page.
  useEffect(() => {
    const call = ++latest.current;
    const abort = new AbortController();
    // A page of the previous query still on its way: not for these results.
    // Dropped (null): its answer, aborted, frees the "more" button.
    moreAbort.current?.abort();
    moreAbort.current = null;
    const asked = JSON.stringify([query.trim(), filters, language]);
    const timer = setTimeout(() => {
      void searchCatalog(
        { q: query.trim(), lang: language, filters, offset: 0, limit: PAGE },
        abort.signal,
      ).then((page) => {
        if (call !== latest.current) return;
        if (!page) {
          setStatus('failed');
          return;
        }
        setHits(page.hits);
        setTotal(page.total);
        setNext(page.next);
        setFacets(page.facets);
        setNames((n) => ({ ...n, ...page.names }));
        setShownKey(asked);
        setStatus('idle');
      });
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, filters, language]);

  const change = (next: CatalogFilters) => {
    setStatus('loading');
    setFilters(next);
  };
  const toggle = (k: FacetKey, value: string) => change(toggled(filters, k, value));

  const showMore = () => {
    const call = latest.current;
    const abort = new AbortController();
    moreAbort.current?.abort();
    moreAbort.current = abort;
    setMore(true);
    void searchCatalog(
      { q: query.trim(), lang: language, filters, offset: next, limit: PAGE },
      abort.signal,
    ).then((page) => {
      if (abort.signal.aborted) {
        // Aborted by a new query (not by a newer page): the button is free again.
        if (moreAbort.current === null) setMore(false);
        return;
      }
      setMore(false);
      if (call !== latest.current || !page) return;
      // A view already shown (the index changed between pages) once only.
      setHits((h) => [...h, ...page.hits.filter((p) => !h.some((x) => x.id === p.id))]);
      setNext(page.next);
      setNames((n) => ({ ...n, ...page.names }));
    });
  };

  const FiltersIcon = catalogIcons.filters;
  const ResetIcon = catalogIcons.reset;
  return (
    <div data-slot="catalog" className="flex flex-col gap-3 px-2.5 py-3">
      <div className="flex items-center gap-1.5">
        <Input
          type="search"
          value={query}
          onChange={(e) => {
            setStatus('loading');
            setQuery(e.target.value);
          }}
          aria-label={t('search_placeholder')}
          placeholder={t('search_placeholder')}
          className="min-w-0 flex-1"
        />
        <Button
          variant="ghost"
          size="icon"
          aria-expanded={filtersOpen}
          aria-controls={panelId}
          aria-label={on > 0 ? `${t('search_filters')} (${on})` : t('search_filters')}
          onClick={() => setFiltersOpen((o) => !o)}
          className={cn('relative shrink-0', on > 0 && 'text-link')}>
          <FiltersIcon aria-hidden="true" />
          {on > 0 && (
            <span
              aria-hidden="true"
              className="absolute top-1 right-1 size-2 rounded-full bg-ring"
            />
          )}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('search_clear')}
          disabled={on === 0 && query === ''}
          onClick={() => {
            setQuery('');
            change(NO_FILTERS);
          }}
          className="shrink-0">
          <ResetIcon aria-hidden="true" />
        </Button>
      </div>
      {filtersOpen && (
        <FiltersPanel
          id={panelId}
          filters={filters}
          facets={facets}
          names={names}
          onChange={change}
        />
      )}
      <p role="status" className="text-small text-muted-foreground">
        {status === 'failed'
          ? t('app_catalog_error')
          : status === 'loading'
            ? t('search_results_loading')
            : total === 0
              ? t('search_results_empty')
              : t('app_catalog_count', { count: total ?? 0 })}
      </p>
      <ul aria-label={t('btn_tab_search')} className="flex flex-col gap-2.5">
        {hits.map((h) => (
          <li key={h.id}>
            <ResultCard
              hit={h}
              filters={filters}
              names={names}
              onToggle={toggle}
              onYears={(from, to) => change({ ...filters, ...yearBounds(from, to, filters) })}
              onMeta={() => metadata.open(metaKey(h.project.id, h.id))}
              activation={
                project
                  ? {
                      on: activeIds.includes(h.id),
                      busy: adding.has(h.id),
                      toggle: () => void activate(h),
                    }
                  : null
              }
              onProject={
                projects && h.project.id ? () => void projects.switchTo(h.project.id) : null
              }
            />
          </li>
        ))}
      </ul>
      {total !== null && next < total && status === 'idle' && shownKey === key && (
        <Button
          variant="secondary"
          size="sm"
          onClick={showMore}
          disabled={more}
          className="self-center">
          {t('app_catalog_more')}
        </Button>
      )}
    </div>
  );
}

/**
 * Years from a card, kept in the slider's range and in order: a bound set
 * past the other one drops the other (`changed` tells which was set).
 */
export function yearBounds(
  from: number | null,
  to: number | null,
  before: CatalogFilters,
): { from: number | null; to: number | null } {
  const clamp = (y: number | null) =>
    y === null ? null : Math.min(YEAR_MAX, Math.max(YEAR_MIN, y));
  let f = clamp(from);
  let t = clamp(to);
  if (f !== null && t !== null && f > t) {
    if (f !== before.from) t = null;
    else f = null;
  }
  return { from: f === YEAR_MIN ? null : f, to: t === YEAR_MAX ? null : t };
}

/** Values of a facet: those with matches, and those picked (even without). */
function values(
  counts: Record<string, number>,
  picked: readonly string[],
  label: (v: string) => string,
  lang: string,
): [string, number][] {
  const collator = new Intl.Collator(lang, { sensitivity: 'base', numeric: true });
  const all = new Map(Object.entries(counts));
  for (const p of picked) if (!all.has(p)) all.set(p, 0);
  return [...all].sort(([a, n], [b, m]) => m - n || collator.compare(label(a), label(b)));
}

/** The advanced filters (legacy "Advanced filtering options"), inline under the search box. */
function FiltersPanel({
  id,
  filters,
  facets,
  names,
  onChange,
}: {
  id: string;
  filters: CatalogFilters;
  facets: CatalogFacets;
  names: Record<string, string>;
  onChange: (f: CatalogFilters) => void;
}) {
  const { t, language } = useI18n();
  const rangeId = useId();
  // The range while a thumb moves; otherwise the filters' (a Clear resets it).
  const [sliding, setSliding] = useState<[number, number] | null>(null);
  const years = sliding ?? [filters.from ?? YEAR_MIN, filters.to ?? YEAR_MAX];
  const place = (c: string) => names[c] ?? c;
  const typeLabel = (v: string) => (isMessageKey(v) ? t(v) : v);
  const group = (
    key: FacetKey,
    legend: string,
    label: (v: string) => string,
    list: [string, number][],
    open: boolean,
  ) =>
    list.length > 0 && (
      <details open={open} className="group/facet">
        <summary className="cursor-pointer py-1 text-body select-none">
          {legend} <span className="text-muted-foreground tabular-nums">({list.length})</span>
        </summary>
        <div className="max-h-56 overflow-auto pe-1">
          <FacetGroup legend={legend} hideLegend>
            {list.map(([v, n]) => (
              <FacetOption
                key={v}
                label={label(v)}
                count={n}
                checked={filters[key].includes(v)}
                onToggle={() => onChange(toggled(filters, key, v))}
              />
            ))}
          </FacetGroup>
        </div>
      </details>
    );
  const places = values(facets.places, filters.places, place, language);
  return (
    <section
      id={id}
      aria-label={t('search_filters')}
      data-slot="catalog-filters"
      className={cn(cardClass, cardPadding, 'flex flex-col gap-2 px-3 py-2.5')}>
      <div className="flex flex-col gap-2 pb-2">
        <div className="flex items-baseline justify-between text-small">
          <span className="tabular-nums">{years[0]}</span>
          <span id={rangeId} className="text-muted-foreground">
            {t('search_year_composite_range')}
          </span>
          <span className="tabular-nums">{years[1]}</span>
        </div>
        <Slider
          className="px-2 py-1"
          min={YEAR_MIN}
          max={YEAR_MAX}
          step={1}
          value={years}
          aria-labelledby={rangeId}
          thumbLabels={[t('app_catalog_year_start'), t('app_catalog_year_end')]}
          onValueChange={(v) => setSliding([v[0] ?? YEAR_MIN, v[1] ?? YEAR_MAX])}
          onValueCommit={(v) => {
            setSliding(null);
            const from = v[0] ?? YEAR_MIN;
            const to = v[1] ?? YEAR_MAX;
            onChange({
              ...filters,
              from: from > YEAR_MIN ? from : null,
              to: to < YEAR_MAX ? to : null,
            });
          }}
        />
      </div>
      {group(
        'keywords',
        t('search_source_keywords'),
        (v) => v,
        values(facets.keywords, filters.keywords, (v) => v, language),
        true,
      )}
      {group(
        'gemet',
        t('search_source_keywords_gemet_label'),
        (v) => v,
        values(facets.gemet, filters.gemet, (v) => v, language),
        false,
      )}
      {places.length > 0 && (
        <details>
          <summary className="cursor-pointer py-1 text-body select-none">
            {t('search_source_keywords_m49')}{' '}
            <span className="text-muted-foreground tabular-nums">({places.length})</span>
          </summary>
          <div className="flex max-h-72 flex-col gap-2 overflow-auto pe-1">
            {(['region', 'country'] as const).map((kind) => {
              const list = places.filter(([c]) => isRegion(c) === (kind === 'region'));
              return (
                list.length > 0 && (
                  <FacetGroup
                    key={kind}
                    legend={t(
                      kind === 'region'
                        ? 'search_source_keywords_group_region'
                        : 'search_source_keywords_group_country',
                    )}>
                    {list.map(([v, n]) => (
                      <FacetOption
                        key={v}
                        label={place(v)}
                        count={n}
                        checked={filters.places.includes(v)}
                        onToggle={() => onChange(toggled(filters, 'places', v))}
                      />
                    ))}
                  </FacetGroup>
                )
              );
            })}
          </div>
        </details>
      )}
      {group(
        'types',
        t('search_view_type'),
        typeLabel,
        values(facets.types, filters.types, typeLabel, language),
        false,
      )}
    </section>
  );
}

/** A keyword, place, type or year on a card: a click filters by it (legacy), again removes it. */
function Chip({
  icon: Icon,
  pressed,
  onClick,
  children,
  label,
}: {
  icon: React.ElementType;
  pressed: boolean;
  onClick: () => void;
  children: React.ReactNode;
  label?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      onClick={onClick}
      className={cn(
        'inline-flex min-h-6 max-w-full items-center gap-1 rounded-sm px-0.5 text-start text-small text-muted-foreground hover:text-foreground',
        'aria-pressed:text-foreground aria-pressed:underline aria-pressed:decoration-link aria-pressed:decoration-2 aria-pressed:underline-offset-4',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
      )}>
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="min-w-0 break-words">{children}</span>
    </button>
  );
}

function ResultCard({
  hit,
  filters,
  names,
  onToggle,
  onYears,
  onMeta,
  onProject,
  activation,
}: {
  hit: CatalogHit;
  filters: CatalogFilters;
  names: Record<string, string>;
  onToggle: (k: FacetKey, v: string) => void;
  onYears: (from: number | null, to: number | null) => void;
  onMeta: () => void;
  onProject: (() => void) | null;
  /** "Activate this view" in the open project; null without one. */
  activation: { on: boolean; busy: boolean; toggle: () => void } | null;
}) {
  const { t } = useI18n();
  const [allKeywords, setAllKeywords] = useState(false);
  const keywords = useMemo(
    () => [
      ...hit.keywords.map((k) => ['keywords', k] as const),
      ...hit.gemet.map((g) => ['gemet', g] as const),
    ],
    [hit.keywords, hit.gemet],
  );
  const shown = allKeywords ? keywords : keywords.slice(0, CARD_KEYWORDS);
  const {
    link: Link,
    meta: Meta,
    project: Project,
    activate: Off,
    active: On,
    keyword,
    gemet,
    place,
    type,
    years,
  } = catalogIcons;
  const Toggle = activation?.on ? On : Off;
  const action =
    'inline-flex min-h-6 items-center gap-1 rounded-sm text-small hover:text-link focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
  return (
    <article
      aria-label={unmarked(hit.title)}
      data-slot="catalog-card"
      className={cn(cardClass, cardPadding, 'flex flex-col gap-2 px-3 py-2.5')}>
      <h3 className="m-0 text-title" dir="auto">
        <Marked text={hit.title} />
      </h3>
      {hit.project.title && <p className="text-small text-muted-foreground">{hit.project.title}</p>}
      {hit.abstract && (
        <p className="line-clamp-5 text-body text-muted-foreground" dir="auto">
          <Marked text={hit.abstract} />
        </p>
      )}
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {hit.project.id && (
          <a
            href={directLink(hit.project.id, hit.id)}
            target="_blank"
            rel="noopener noreferrer"
            className={action}>
            <Link aria-hidden="true" className="size-3.5" />
            {t('search_view_link')}
          </a>
        )}
        <button type="button" onClick={onMeta} className={action}>
          <Meta aria-hidden="true" className="size-3.5" />
          {t('search_show_view_meta')}
        </button>
        {activation && (
          <button
            type="button"
            aria-pressed={activation.on}
            // Busy, not disabled: focus stays on the button while the view loads.
            aria-disabled={activation.busy || undefined}
            aria-busy={activation.busy || undefined}
            onClick={() => !activation.busy && activation.toggle()}
            className={cn(action, 'aria-pressed:text-link aria-disabled:opacity-50')}>
            <Toggle aria-hidden="true" className="size-3.5" />
            {t('search_view_toggle')}
          </button>
        )}
        {onProject && (
          <button type="button" onClick={onProject} className={action}>
            <Project aria-hidden="true" className="size-3.5" />
            {t('app_catalog_open_project')}
          </button>
        )}
      </div>
      {(keywords.length > 0 || hit.places.length > 0 || hit.type) && (
        <div className="flex flex-wrap gap-x-2.5 gap-y-0.5">
          {shown.map(([k, v]) => (
            <Chip
              key={`${k}:${v}`}
              icon={k === 'gemet' ? gemet : keyword}
              pressed={filters[k].includes(v)}
              onClick={() => onToggle(k, v)}>
              {v}
            </Chip>
          ))}
          {keywords.length > CARD_KEYWORDS && (
            <button
              type="button"
              aria-expanded={allKeywords}
              onClick={() => setAllKeywords((a) => !a)}
              className={cn(action, 'text-link')}>
              {allKeywords
                ? t('app_catalog_less')
                : t('app_catalog_more_keywords', { count: keywords.length - CARD_KEYWORDS })}
            </button>
          )}
          {hit.places.map((c) => (
            <Chip
              key={c}
              icon={place}
              pressed={filters.places.includes(c)}
              onClick={() => onToggle('places', c)}>
              {names[c] ?? c}
            </Chip>
          ))}
          {hit.type && (
            <Chip
              icon={type}
              pressed={filters.types.includes(hit.type)}
              onClick={() => onToggle('types', hit.type)}>
              {isMessageKey(hit.type) ? t(hit.type) : hit.type}
            </Chip>
          )}
        </div>
      )}
      {hit.years && (
        <div className="flex gap-2.5">
          <Chip
            icon={years}
            pressed={filters.from === hit.years[0]}
            label={t('app_catalog_from_year', { year: hit.years[0] })}
            onClick={() =>
              onYears(filters.from === hit.years?.[0] ? null : (hit.years?.[0] ?? null), filters.to)
            }>
            {hit.years[0]}
          </Chip>
          <Chip
            icon={years}
            pressed={filters.to === hit.years[1]}
            label={t('app_catalog_to_year', { year: hit.years[1] })}
            onClick={() =>
              onYears(filters.from, filters.to === hit.years?.[1] ? null : (hit.years?.[1] ?? null))
            }>
            {hit.years[1]}
          </Chip>
        </div>
      )}
    </article>
  );
}
