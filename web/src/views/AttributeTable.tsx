// SPDX-License-Identifier: GPL-3.0-or-later
// Attribute table of a vector view (docs/views.md, "Attribute table"),
// legacy `viewToTableAttributeModal`: docked at the foot of the map, so the
// map and the view card stay usable; it follows the view's filters (a
// change reloads it from the first page). Tabulator (D-8) shows pages the
// API answers (`GET /projects/{p}/views/{v}/table`), sorted by the API.
// Loaded on demand: Tabulator stays out of the first bundle.
import { X } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AjaxModule, PageModule, ResizeColumnsModule, SortModule, Tabulator, type Options } from 'tabulator-tables';
import 'tabulator-tables/dist/css/tabulator.min.css';

import { useI18n } from '@/i18n/context';
import { cardClass } from '@/lib/surface';
import { cn } from '@/lib/utils';

import { NO_FILTER } from './filters';
import { resolveText } from './model';
import { useViews } from './store';
import { tableQuery } from './table-query';
import './attribute-table.css';

Tabulator.registerModule([AjaxModule, PageModule, SortModule, ResizeColumnsModule]);

const PAGE = 100;

interface Page {
  columns: { name: string; type: string }[];
  rows: unknown[][];
  total: number;
}

function decodePage(body: unknown): Page | null {
  if (typeof body !== 'object' || body === null) return null;
  const b = body as Record<string, unknown>;
  if (!Array.isArray(b.columns) || !Array.isArray(b.rows) || typeof b.total !== 'number') return null;
  const columns = b.columns.flatMap((c) =>
    typeof c === 'object' && c !== null && typeof (c as { name?: unknown }).name === 'string'
      ? [{ name: (c as { name: string }).name, type: String((c as { type?: unknown }).type ?? '') }]
      : [],
  );
  return { columns, rows: b.rows.filter(Array.isArray) as unknown[][], total: b.total };
}

export default function AttributeTable() {
  const { t, language } = useI18n();
  const { views, project, filters, table } = useViews();
  const id = useSyncExternalStore(table.subscribe, table.getSnapshot);
  const states = useSyncExternalStore(filters.subscribe, filters.getSnapshot);
  const view = id ? views?.find((v) => v.id === id) ?? null : null;
  const state = (view && states.get(view.id)) ?? NO_FILTER;
  const host = useRef<HTMLDivElement>(null);
  const pager = useRef<HTMLDivElement>(null);
  const grid = useRef<Tabulator | null>(null);
  // Read by the request function: the latest view and filters.
  const latest = useRef({ view, state, project });
  useLayoutEffect(() => {
    latest.current = { view, state, project };
  });
  const [total, setTotal] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const gridId = `${baseId}-grid`;

  // One grid per view: built when the table opens, destroyed when it closes.
  useEffect(() => {
    if (!view || !host.current || !pager.current) return;
    const options: Options = {
      height: '100%',
      layout: 'fitDataFill',
      nestedFieldSeparator: false,
      placeholder: t('search_results_empty'),
      ajaxURL: 'table',
      ajaxRequestFunc: async (_url: string, _config: unknown, params: { page?: number; size?: number; sort?: { field: string; dir: string }[] }) => {
        const { view: v, state: s, project: p } = latest.current;
        if (!v || !p) return { last_page: 1, data: [] };
        const size = params.size ?? PAGE;
        const page = params.page ?? 1;
        const sort = params.sort?.[0];
        const q = tableQuery(v, s, { offset: (page - 1) * size, limit: size, sort: sort?.field ?? null, desc: sort?.dir === 'desc' });
        const res = await fetch(`/api/projects/${encodeURIComponent(p)}/views/${encodeURIComponent(v.id)}/table?${q}`, { credentials: 'same-origin' });
        const body = res.ok ? decodePage(await res.json()) : null;
        if (!body) {
          setFailed(true);
          return { last_page: 1, data: [] };
        }
        setFailed(false);
        setTotal(body.total);
        const data = body.rows.map((row) => Object.fromEntries(body.columns.map((c, i) => [c.name, row[i]])));
        if (grid.current && grid.current.getColumns().length === 0) {
          grid.current.setColumns(
            body.columns.map((c) => ({
              title: c.name,
              field: c.name,
              // Legacy hides gid: it identifies rows, it is not data.
              visible: c.name !== 'gid',
              hozAlign: /int|numeric|double|real/.test(c.type) ? ('right' as const) : ('left' as const),
            })),
          );
        }
        return { last_page: Math.max(1, Math.ceil(body.total / size)), data };
      },
      pagination: true,
      // The pager in our footer: a grid may hold rows only.
      paginationElement: pager.current,
      paginationMode: 'remote',
      paginationSize: PAGE,
      sortMode: 'remote',
      columns: [],
      locale: 'mapx',
      langs: {
        mapx: {
          pagination: {
            first: t('app_table_first'),
            first_title: t('app_table_first'),
            last: t('app_table_last'),
            last_title: t('app_table_last'),
            prev: t('app_table_prev'),
            prev_title: t('app_table_prev'),
            next: t('app_table_next'),
            next_title: t('app_table_next'),
            page_title: t('app_table_page'),
          },
        },
      },
    };
    const g = new Tabulator(host.current, options);
    grid.current = g;
    const root = host.current;
    // ARIA: Tabulator makes its root the grid, around a focusable scroll box
    // that is no row. The scroll box becomes the grid, owning the header.
    g.on('tableBuilt', () => {
      const holder = root.querySelector<HTMLElement>('.tabulator-tableholder');
      const header = root.querySelector<HTMLElement>('.tabulator-header');
      if (!holder || !header) return;
      root.removeAttribute('role');
      header.id ||= `${root.id}-header`;
      holder.setAttribute('role', 'grid');
      holder.setAttribute('aria-owns', header.id);
      holder.setAttribute('aria-labelledby', titleId);
    });
    return () => {
      g.destroy();
      if (grid.current === g) grid.current = null;
      setTotal(null);
    };
    // Rebuilt for another view only; filters reload the data (below).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view?.id]);

  // The filters of the view changed: back to the first page.
  useEffect(() => {
    const g = grid.current;
    if (!g) return;
    void g.setData().catch(() => setFailed(true));
  }, [state]);

  if (!view) return null;
  const title = resolveText(view.title, language).text || view.id;
  return (
    <section
      data-slot="attribute-table"
      aria-label={t('app_table_title', { title })}
      className={cn(cardClass, 'pointer-events-auto flex h-full min-h-0 w-full flex-col overflow-hidden')}
    >
      <header className="flex items-center gap-3 border-b border-input px-4 py-1.5">
        <h2 id={titleId} className="m-0 min-w-0 flex-1 truncate text-body">
          {t('btn_opt_attribute_table')} <span className="text-muted-foreground">{title}</span>
        </h2>
        {total !== null && (
          <span role="status" className="text-small text-muted-foreground tabular-nums">
            {t('app_table_rows', { count: total })}
          </span>
        )}
        <button
          type="button"
          onClick={() => table.close()}
          className="inline-flex size-6 items-center justify-center rounded-full border border-faded text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <X aria-hidden="true" className="size-3.5" />
          <span className="sr-only">{t('btn_close')}</span>
        </button>
      </header>
      {failed && (
        <p role="alert" className="px-4 py-2 text-small text-destructive">
          {t('app_table_error')}
        </p>
      )}
      <div ref={host} id={gridId} data-slot="attribute-table-grid" className="mx-attribute-table min-h-0 flex-1" />
      <div ref={pager} data-slot="attribute-table-pager" className="mx-attribute-table-pager flex justify-end border-t border-input px-2 py-1" />
    </section>
  );
}
