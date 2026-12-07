// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * SearchBrowser: the one search engine of MapX pickers (D-24; legacy source
 * browser). A search box, filters and sort in a popover, a preview of the
 * row in hand, the count of matches and rich rows, read page by page from
 * the server. It knows no entity: a resolver gives it the search, the
 * filters and how a row reads (sources, users, attributes…). Shown in its
 * own window by `SearchPicker` (picker-field.tsx).
 */
import { Check } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type * as React from 'react';

import { useI18n } from '@/i18n/context';
import { itemHighlight } from '@/lib/focus';
import { cn } from '@/lib/utils';

import { SelectField, TextField } from './form-fields';
import { IconButton } from './icon-button';
import { filterIcons, type LucideIcon } from './icons';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';

/** How an item reads in the list, in a chip and in the preview. */
export interface SearchRow {
  id: string;
  title: string;
  icon?: LucideIcon;
  /** Short facts that tell it apart from its homonyms (type, size, date). */
  meta?: readonly string[];
}

/** A filter of the popover; its value is a text kept under `id` (empty: any). */
export type SearchFilter =
  | {
      kind: 'select';
      id: string;
      label: string;
      /** The choices, without the "any" one (added first). */
      options: readonly { value: string; label: string; count?: number }[];
    }
  | {
      /** Two bounds, kept under `from` and `to`. */
      kind: 'range';
      id: string;
      label: string;
      type: 'date' | 'number';
      from: string;
      to: string;
    };

/** What the browser asks its resolver. */
export interface SearchRequest {
  text: string;
  /** Filter values by id (ranges: by `from` and `to`); empty ones left out. */
  filters: Readonly<Record<string, string>>;
  sort: string;
  offset: number;
}

export interface SearchPage<T, F = unknown> {
  items: readonly T[];
  total: number;
  /** Offset of the next page; null: the last one. */
  next: number | null;
  /** What the matches hold (counts by type, editors…), as the server gives it: the resolver builds its filters from it. */
  facets?: F;
}

/**
 * An entity the browser searches. `search` is also what is searched: keep
 * the same function while the scope (project, accepted types) is the same,
 * and give another one when it changes; the browser then starts again.
 * The other members only say how things read: they may change at any time.
 */
export interface SearchResolver<T, F = unknown> {
  search: (request: SearchRequest, signal: AbortSignal) => Promise<SearchPage<T, F>>;
  row: (item: T) => SearchRow;
  /** The filters, from the facets of the last first page read (none read yet: undefined). */
  filters?: (facets: F | undefined) => readonly SearchFilter[];
  /** Sort orders, the default first. */
  sorts?: readonly { id: string; label: string }[];
  /** More about the row in hand (a thumbnail, its author, its size). */
  preview?: (item: T) => React.ReactNode;
}

export interface SearchBrowserProps<T, F = unknown> {
  resolver: SearchResolver<T, F>;
  /** Names the search box and the list. */
  label: string;
  placeholder?: string;
  /** Ids of the chosen rows. */
  selected: readonly string[];
  /** A row clicked, or Enter on it: chosen (one) or toggled (several). */
  onPick: (item: T) => void;
  /** A row double-clicked: chosen and done (one choice only). */
  onConfirm?: (item: T) => void;
  multiple?: boolean;
  /** The search box takes the focus when shown (a window just opened). */
  autoFocus?: boolean;
  className?: string;
}

const DEBOUNCE_MS = 200;

/** The pages read of one question to one search. */
type Found<T, F> = {
  by: SearchResolver<T, F>['search'];
  key: string;
  items: readonly T[];
  total: number;
  next: number | null;
  facets: F | undefined;
  /** The first page could not be read. */
  failed: boolean;
  /** The next page could not be read. */
  moreFailed: boolean;
};

/** A select filter as it was when its option was chosen. */
interface Kept {
  label: string;
  option: { value: string; label: string };
}

const clean = (filters: Readonly<Record<string, string>>) =>
  Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== ''));

export function SearchBrowser<T, F = unknown>({
  resolver,
  label,
  placeholder,
  selected,
  onPick,
  onConfirm,
  multiple = false,
  autoFocus = false,
  className,
}: SearchBrowserProps<T, F>) {
  const { t, language } = useI18n();
  const id = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const moreAbort = useRef<AbortController | null>(null);
  const [text, setText] = useState('');
  const [filters, setFilters] = useState<Record<string, string>>({});
  // The chosen option of each select filter: it stays offered when the
  // matches no longer hold it (another text), so it can be seen and left.
  const [kept, setKept] = useState<Record<string, Kept>>({});
  const [sort, setSort] = useState(resolver.sorts?.[0]?.id ?? '');
  const [active, setActive] = useState(0);
  const [found, setFound] = useState<Found<T, F> | null>(null);
  const [retry, setRetry] = useState(0);

  const { search } = resolver;
  const asked = useMemo(
    () => ({ text: text.trim(), filters: clean(filters), sort }),
    [text, filters, sort],
  );
  const key = JSON.stringify(asked);

  // The first page of what is asked: debounced; a newer question, or another
  // search, aborts it and the next page being read.
  useEffect(() => {
    const abort = new AbortController();
    const timer = setTimeout(() => {
      const base = { by: search, key, moreFailed: false };
      search({ ...asked, offset: 0 }, abort.signal).then(
        (page) => {
          if (abort.signal.aborted) return;
          setFound({ ...base, ...page, facets: page.facets, failed: false });
          setActive(0);
        },
        () => {
          if (abort.signal.aborted) return;
          setFound((f) => ({
            ...base,
            items: [],
            total: 0,
            next: null,
            facets: f?.by === search ? f.facets : undefined,
            failed: true,
          }));
        },
      );
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
      moreAbort.current?.abort();
    };
    // `key` stands for `asked`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, key, retry]);

  // What is shown answers what is asked: only then may a row be picked.
  const fresh = found !== null && found.by === search && found.key === key;

  /** The next page of the same question, added to the list. */
  const readMore = () => {
    if (!fresh || found.next === null) return;
    moreAbort.current?.abort();
    const abort = new AbortController();
    moreAbort.current = abort;
    const from = found.next;
    const same = (f: Found<T, F> | null): f is Found<T, F> =>
      f !== null && f.by === search && f.key === key && f.next === from;
    search({ ...asked, offset: from }, abort.signal).then(
      (page) => {
        if (abort.signal.aborted) return;
        // The button goes with the last page: the focus it held goes to the search box.
        if (page.next === null && document.activeElement === moreRef.current) {
          inputRef.current?.focus();
        }
        setFound((f) =>
          same(f)
            ? {
                ...f,
                items: [...f.items, ...page.items],
                total: page.total,
                next: page.next,
                moreFailed: false,
              }
            : f,
        );
      },
      () => {
        if (abort.signal.aborted) return;
        setFound((f) => (same(f) ? { ...f, moreFailed: true } : f));
      },
    );
  };

  // After the window that shows it took the focus.
  useEffect(() => {
    if (!autoFocus) return;
    const timer = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, [autoFocus]);

  // Never the rows of another scope, even while its answer is awaited.
  const items = useMemo(() => (found?.by === search ? found.items : []), [found, search]);
  const { row } = resolver;
  const rows = useMemo(() => items.map((i) => row(i)), [items, row]);
  const current = Math.min(active, Math.max(rows.length - 1, 0));
  const inHand = items[current];
  const chosen = useMemo(() => new Set(selected), [selected]);
  const optionId = (i: number) => `${id}-row-${i}`;

  useEffect(() => {
    listRef.current?.children.item(current)?.scrollIntoView?.({ block: 'nearest' });
  }, [current]);

  const facets = found?.by === search ? found.facets : undefined;
  const offered = resolver.filters?.(facets) ?? [];
  const held = Object.entries(kept).filter(([name, k]) => filters[name] === k.option.value);
  const shownFilters: SearchFilter[] = [
    ...offered.map((f) => {
      const k = held.find(([name]) => name === f.id)?.[1];
      return f.kind === 'select' && k && !f.options.some((o) => o.value === k.option.value)
        ? { ...f, options: [...f.options, { ...k.option, count: 0 }] }
        : f;
    }),
    ...held
      .filter(([name]) => !offered.some((f) => f.id === name))
      .map(([name, k]) => ({
        kind: 'select' as const,
        id: name,
        label: k.label,
        options: [{ ...k.option, count: 0 }],
      })),
  ];
  const filtersOn = Object.keys(asked.filters).length;
  const setFilter = useCallback(
    (name: string, value: string) => setFilters((f) => ({ ...f, [name]: value })),
    [],
  );

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    const n = rows.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (n) setActive((current + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      // Never a row of the former answer.
      if (fresh && inHand !== undefined) onPick(inHand);
    }
  };

  const count = (n: number) => n.toLocaleString(language);
  const status = !fresh
    ? t('app_picker_searching')
    : found.failed || found.moreFailed
      ? t('app_browser_failed')
      : found.total === 0
        ? t('app_picker_none')
        : t('app_browser_count', { shown: count(rows.length), total: count(found.total) });

  const SearchIcon = filterIcons.search;
  const FiltersIcon = filterIcons.filters;
  return (
    <div data-slot="search-browser" className={cn('flex min-h-0 flex-1 flex-col', className)}>
      <div className="flex items-center gap-2 border-b border-border px-6 py-3">
        <div className="relative min-w-0 flex-1">
          <SearchIcon
            aria-hidden="true"
            className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            ref={inputRef}
            type="search"
            role="combobox"
            autoComplete="off"
            aria-label={label}
            aria-expanded="true"
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={rows.length ? optionId(current) : undefined}
            placeholder={placeholder ?? t('app_picker_type')}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            className="ps-8"
          />
        </div>
        {(shownFilters.length > 0 || (resolver.sorts?.length ?? 0) > 1) && (
          <Popover>
            <PopoverTrigger asChild>
              <IconButton
                aria-label={
                  filtersOn ? t('app_browser_filters_on', { count: filtersOn }) : t('app_filters')
                }
                aria-pressed={filtersOn > 0}>
                <FiltersIcon aria-hidden="true" />
              </IconButton>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              aria-label={t('app_filters')}
              className="flex w-72 flex-col gap-3">
              {shownFilters.map((f) =>
                f.kind === 'select' ? (
                  <SelectField
                    key={f.id}
                    label={f.label}
                    value={filters[f.id] ?? ''}
                    onChange={(v) => {
                      setFilter(f.id, v);
                      const option = f.options.find((o) => o.value === v);
                      if (option) {
                        const { value, label: name } = option;
                        setKept((k) => ({
                          ...k,
                          [f.id]: { label: f.label, option: { value, label: name } },
                        }));
                      }
                    }}
                    options={[
                      { value: '', label: t('app_browser_any') },
                      ...f.options.map((o) => ({
                        value: o.value,
                        label: o.count === undefined ? o.label : `${o.label} (${count(o.count)})`,
                      })),
                    ]}
                  />
                ) : (
                  <fieldset key={f.id} className="flex min-w-0 flex-col gap-1">
                    <legend className="text-small text-muted-foreground">{f.label}</legend>
                    <div className="grid grid-cols-2 gap-2">
                      <TextField
                        label={t('app_browser_from')}
                        type={f.type}
                        value={filters[f.from] ?? ''}
                        onChange={(v) => setFilter(f.from, v)}
                      />
                      <TextField
                        label={t('app_browser_to')}
                        type={f.type}
                        value={filters[f.to] ?? ''}
                        onChange={(v) => setFilter(f.to, v)}
                      />
                    </div>
                  </fieldset>
                ),
              )}
              {resolver.sorts && resolver.sorts.length > 1 && (
                <SelectField
                  label={t('app_browser_sort')}
                  value={sort}
                  onChange={setSort}
                  options={resolver.sorts.map((s) => ({ value: s.id, label: s.label }))}
                />
              )}
              <Button
                type="button"
                className="self-end"
                disabled={filtersOn === 0}
                onClick={() => setFilters({})}>
                {t('app_browser_clear')}
              </Button>
            </PopoverContent>
          </Popover>
        )}
      </div>

      {resolver.preview && inHand !== undefined && (
        <section
          data-slot="search-preview"
          aria-label={t('app_browser_preview')}
          className="border-b border-border px-6 py-3">
          {resolver.preview(inHand)}
        </section>
      )}

      <div className="flex items-center gap-2 px-6 py-2 text-small text-muted-foreground">
        <p role="status" className="min-w-0 flex-1 truncate">
          {status}
        </p>
        {fresh && (found.failed || found.moreFailed) && (
          <Button
            type="button"
            onClick={() => (found.failed ? setRetry((n) => n + 1) : readMore())}>
            {t('app_browser_retry')}
          </Button>
        )}
      </div>

      <ul
        ref={listRef}
        id={`${id}-list`}
        role="listbox"
        aria-label={label}
        aria-multiselectable={multiple || undefined}
        aria-busy={!fresh}
        className={cn(
          'flex min-h-0 flex-1 flex-col overflow-y-auto border-t border-border',
          !fresh && 'pointer-events-none opacity-60',
        )}>
        {rows.map((row, i) => {
          const item = items[i] as T;
          const Icon = row.icon;
          return (
            <li
              key={row.id}
              id={optionId(i)}
              role="option"
              aria-selected={chosen.has(row.id)}
              data-highlighted={i === current ? '' : undefined}
              onClick={() => {
                if (!fresh) return;
                setActive(i);
                onPick(item);
              }}
              onDoubleClick={() => fresh && !multiple && onConfirm?.(item)}
              className={cn(
                'flex cursor-pointer items-center gap-3 border-b border-border px-6 py-2',
                itemHighlight,
              )}>
              {Icon && (
                <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              )}
              <span className="flex min-w-0 flex-1 flex-col">
                <span dir="auto" className="truncate text-control text-foreground">
                  {row.title}
                </span>
                {row.meta && row.meta.length > 0 && (
                  <span className="truncate text-meta text-muted-foreground">
                    {row.meta.join(' · ')}
                  </span>
                )}
              </span>
              {chosen.has(row.id) && (
                <Check aria-hidden="true" className="size-4 shrink-0 text-foreground" />
              )}
            </li>
          );
        })}
      </ul>
      {fresh && found.next !== null && (
        <div className="flex justify-center border-t border-border px-6 py-2">
          <Button ref={moreRef} type="button" onClick={readMore}>
            {t('app_browser_more')}
          </Button>
        </div>
      )}
    </div>
  );
}
