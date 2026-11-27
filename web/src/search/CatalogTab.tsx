// SPDX-License-Identifier: GPL-3.0-or-later
// The Catalog tab (docs/search.md; board 08 "Catalog search", legacy search
// panel): public views of every public project, searched as you type, by
// type; each result a card with its title and description, matches
// highlighted, and its actions: its metadata, its project.
import { FolderOpen, Info } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/context';
import { cardClass, cardPadding } from '@/lib/surface';
import { cn } from '@/lib/utils';
import { useOptionalProjectStore } from '@/projects/store';
import { metaKey, useViews } from '@/views/store';

import { type CatalogHit, marked, searchCatalog, unmarked } from './catalog';

const PAGE = 20;
const TYPES = ['vt', 'rt', 'cc', 'sm'] as const;

/** A marked text: its matches in `<mark>` (React elements, never HTML). */
function Marked({ text }: { text: string }) {
  return (
    <>
      {marked(text).map(([part, hit], i) =>
        hit ? (
          <mark key={i} className="bg-transparent text-inherit underline decoration-link decoration-2 underline-offset-4">
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

export function CatalogTab() {
  const { t, language } = useI18n();
  const { metadata } = useViews();
  const projects = useOptionalProjectStore();
  const [query, setQuery] = useState('');
  const [type, setType] = useState<string | null>(null);
  const [hits, setHits] = useState<CatalogHit[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [types, setTypes] = useState<Record<string, number>>({});
  const [status, setStatus] = useState<'idle' | 'loading' | 'failed'>('loading');
  const [more, setMore] = useState(false);
  /** The query the shown results answer: "Show more" only extends those. */
  const [shownKey, setShownKey] = useState('');
  const moreAbort = useRef<AbortController | null>(null);
  const key = JSON.stringify([query.trim(), type, language]);
  const latest = useRef(0);

  // As you type (a quarter of a second after the last key), from the first page.
  useEffect(() => {
    const call = ++latest.current;
    const abort = new AbortController();
    // A page of the previous query still on its way: not for these results.
    moreAbort.current?.abort();
    const asked = JSON.stringify([query.trim(), type, language]);
    const timer = setTimeout(() => {
      void searchCatalog({ q: query.trim(), lang: language, type, offset: 0, limit: PAGE }, abort.signal).then((page) => {
        if (call !== latest.current) return;
        if (!page) {
          setStatus('failed');
          return;
        }
        setHits(page.hits);
        setTotal(page.total);
        setShownKey(asked);
        // Counts by type follow the query, not the type picked.
        if (!type) setTypes(page.types);
        setStatus('idle');
      });
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, type, language]);

  const showMore = () => {
    const call = latest.current;
    const abort = new AbortController();
    moreAbort.current?.abort();
    moreAbort.current = abort;
    setMore(true);
    void searchCatalog({ q: query.trim(), lang: language, type, offset: hits.length, limit: PAGE }, abort.signal).then((page) => {
      if (abort.signal.aborted) return;
      setMore(false);
      if (call !== latest.current || !page) return;
      setHits((h) => [...h, ...page.hits]);
    });
  };

  return (
    <div data-slot="catalog" className="flex flex-col gap-3 px-2.5 py-3">
      <Input
        type="search"
        value={query}
        onChange={(e) => {
          setStatus('loading');
          setQuery(e.target.value);
        }}
        aria-label={t('app_catalog_placeholder')}
        placeholder={t('app_catalog_placeholder')}
      />
      <div role="group" aria-label={t('search_view_type')} className="flex flex-wrap gap-1.5">
        {TYPES.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={type === k}
            onClick={() => {
              setStatus('loading');
              setType((v) => (v === k ? null : k));
            }}
            className={cn(
              'inline-flex min-h-6 items-center gap-1.5 rounded-full border border-border px-2.5 text-small',
              'aria-pressed:border-ring aria-pressed:bg-surface-contrast',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
            )}
          >
            {t(k)}
            <span className="text-muted-foreground tabular-nums">{types[k] ?? 0}</span>
          </button>
        ))}
      </div>
      <p role="status" className="text-small text-muted-foreground">
        {status === 'failed' ? t('app_catalog_error') : status === 'loading' ? t('search_results_loading') : total === 0 ? t('search_results_empty') : t('app_catalog_count', { count: total ?? 0 })}
      </p>
      <ul aria-label={t('btn_tab_search')} className="flex flex-col gap-2.5">
        {hits.map((h) => (
          <li key={h.id}>
            <article aria-label={unmarked(h.title)} className={cn(cardClass, cardPadding, 'flex flex-col gap-1.5 px-3 py-2.5')}>
              <h3 className="m-0 text-title" dir="auto">
                <Marked text={h.title} />
              </h3>
              {h.project.title && <p className="text-small text-muted-foreground">{h.project.title}</p>}
              {h.abstract && (
                <p className="line-clamp-4 text-body text-muted-foreground" dir="auto">
                  <Marked text={h.abstract} />
                </p>
              )}
              <div className="flex flex-wrap gap-1 pt-1">
                <Button variant="ghost" size="sm" onClick={() => metadata.open(metaKey(h.project.id, h.id))}>
                  <Info aria-hidden="true" />
                  {t('btn_opt_meta')}
                </Button>
                {projects && h.project.id && (
                  <Button variant="ghost" size="sm" onClick={() => void projects.switchTo(h.project.id)}>
                    <FolderOpen aria-hidden="true" />
                    {t('app_catalog_open_project')}
                  </Button>
                )}
              </div>
            </article>
          </li>
        ))}
      </ul>
      {total !== null && hits.length < total && status === 'idle' && shownKey === key && (
        <Button variant="secondary" size="sm" onClick={showMore} disabled={more} className="self-center">
          {t('app_catalog_more')}
        </Button>
      )}
    </div>
  );
}
