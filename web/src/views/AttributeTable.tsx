// SPDX-License-Identifier: GPL-3.0-or-later
// Attribute table of a vector view (docs/views.md, "Attribute table"),
// legacy `viewToTableAttributeModal`: a floating window (move, resize) over
// the map, so the map and the view card stay usable; it follows the view's
// filters (a change reloads it). Tabulator (D-8) scrolls through the rows,
// loading pages from the API as it goes (`GET /projects/{p}/views/{v}/table`,
// sorted by the API), with row numbers and wrapped text, as legacy.
// Loaded on demand: Tabulator stays out of the first bundle.
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import {
  AjaxModule,
  FormatModule,
  PageModule,
  ResizeColumnsModule,
  SortModule,
  Tabulator,
  type Options,
} from 'tabulator-tables';
import 'tabulator-tables/dist/css/tabulator.min.css';

import { FloatingWindow } from '@/components/floating-window';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n/context';

import { NO_FILTER } from './filters';
import { resolveText } from './model';
import { useViews } from './store';
import { tableQuery } from './table-query';
import type { ViewItem } from './types';
import './attribute-table.css';

// FormatModule: cells and titles as plain text (source values are untrusted).
Tabulator.registerModule([AjaxModule, FormatModule, PageModule, SortModule, ResizeColumnsModule]);

/** Rows a request: Tabulator asks for the next block when the scroll nears the end. */
const BLOCK = 100;

interface Page {
  columns: { name: string; type: string }[];
  rows: unknown[][];
  /** Null when not asked (`count=0`). */
  total: number | null;
}

function decodePage(body: unknown): Page | null {
  if (typeof body !== 'object' || body === null) return null;
  const b = body as Record<string, unknown>;
  if (
    !Array.isArray(b.columns) ||
    !Array.isArray(b.rows) ||
    (typeof b.total !== 'number' && b.total !== null)
  )
    return null;
  const columns = b.columns.flatMap((c) =>
    typeof c === 'object' && c !== null && typeof (c as { name?: unknown }).name === 'string'
      ? [{ name: (c as { name: string }).name, type: String((c as { type?: unknown }).type ?? '') }]
      : [],
  );
  return {
    columns,
    rows: b.rows.filter(Array.isArray) as unknown[][],
    total: typeof b.total === 'number' ? b.total : null,
  };
}

/** The open tables: a window per view, several at once (docs/design.md, "Windows"). */
export default function AttributeTable() {
  const { views, table } = useViews();
  const open = useSyncExternalStore(table.subscribe, table.getSnapshot);
  // A view no longer listed (removed, another list) closes its table; a
  // list still loading keeps them.
  useEffect(() => {
    if (!views) return;
    for (const { key } of open) if (!views.some((v) => v.id === key)) table.close(key);
  }, [views, open, table]);
  return open.map(({ key, request }) => {
    const view = views?.find((v) => v.id === key);
    return view ? (
      <TableWindow key={key} view={view} focusRequest={request} onClose={() => table.close(key)} />
    ) : null;
  });
}

function TableWindow({
  view,
  focusRequest,
  onClose,
}: {
  view: ViewItem;
  focusRequest: number;
  onClose: () => void;
}) {
  const { t, language } = useI18n();
  const { project, filters } = useViews();
  const states = useSyncExternalStore(filters.subscribe, filters.getSnapshot);
  const state = states.get(view.id) ?? NO_FILTER;
  const host = useRef<HTMLDivElement>(null);
  const grid = useRef<Tabulator | null>(null);
  // A grid per filter state: a change builds a new one, so no answer of the
  // old filters can land in it (opacity is no filter).
  const filterKey = JSON.stringify([state.legend, state.values, state.numeric, state.time]);
  const [total, setTotal] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const gridName = useId();

  useEffect(() => {
    const box = host.current;
    if (!box) return;
    // An element per grid: a grid still finishing its build never meets the next one.
    const root = document.createElement('div');
    root.className = 'mx-attribute-table h-full';
    box.appendChild(root);
    const abort = new AbortController();
    /** The window closed: its grid only waits to be destroyed. */
    let disposed = false;
    let g: Tabulator | null = null;
    /** Bumped by a sort: answers of an earlier sort are dropped. */
    let sorting = 0;
    const filterState = state;
    /** The total of the current filters: later blocks do not count again. */
    const counted = { key: '', total: 0 };
    const options: Options = {
      height: '100%',
      layout: 'fitDataStretch',
      nestedFieldSeparator: false,
      placeholder: t('search_results_empty'),
      ajaxURL: 'table',
      ajaxRequestFunc: async (
        _url: string,
        _config: unknown,
        params: { page?: number; size?: number; sort?: { field: string; dir: string }[] },
      ) => {
        const s = filterState;
        const p = project;
        if (!p || abort.signal.aborted) return { last_page: 1, data: [] };
        const asked = sorting;
        const size = params.size ?? BLOCK;
        const page = params.page ?? 1;
        const sort = params.sort?.[0];
        const q = tableQuery(view, s, {
          offset: (page - 1) * size,
          limit: size,
          sort: sort?.field ?? null,
          desc: sort?.dir === 'desc',
        });
        const key = tableQuery(view, s, {
          offset: 0,
          limit: size,
          sort: null,
          desc: false,
        }).toString();
        const known = counted.key === key;
        if (known) q.set('count', '0');
        let body: Page | null = null;
        try {
          const res = await fetch(
            `/api/projects/${encodeURIComponent(p)}/views/${encodeURIComponent(view.id)}/table?${q}`,
            {
              credentials: 'same-origin',
              signal: abort.signal,
            },
          );
          body = res.ok ? decodePage(await res.json()) : null;
        } catch {
          body = null;
        }
        // Closed: answered empty, so a grid still building ends its first load,
        // is built, then destroyed (a pending first load would keep it alive).
        if (disposed) return { last_page: 1, data: [] };
        // Another grid, or sorted again since: not this view of the data.
        // Never answered (Tabulator would apply it): left pending.
        if (abort.signal.aborted || grid.current !== g || asked !== sorting)
          return new Promise<never>(() => {});
        if (!body) {
          setFailed(true);
          return { last_page: 1, data: [] };
        }
        if (!known) {
          counted.key = key;
          counted.total = body.total ?? 0;
        }
        setFailed(false);
        setTotal(counted.total);
        if (g && g.getColumns().length === 0) {
          g.setColumns([
            // Row numbers, as legacy.
            {
              title: '#',
              formatter: 'rownum',
              headerSort: false,
              hozAlign: 'right',
              width: 56,
              frozen: false,
              cssClass: 'mx-table-rownum',
            },
            ...body.columns.map((c) => ({
              title: c.name,
              field: c.name,
              // Legacy hides gid: it identifies rows, it is not data.
              visible: c.name !== 'gid',
              hozAlign: /int|numeric|double|real/.test(c.type)
                ? ('right' as const)
                : ('left' as const),
              // Long text wraps (escaped: `textarea` writes text, not markup).
              formatter: 'textarea' as const,
              titleFormatter: 'plaintext' as const,
              maxInitialWidth: 360,
            })),
          ]);
        }
        const data = body.rows.map((row) =>
          Object.fromEntries(body.columns.map((c, i) => [c.name, row[i]])),
        );
        return { last_page: Math.max(1, Math.ceil(counted.total / size)), data };
      },
      // Continuous scroll: blocks load as the scroll nears the end.
      progressiveLoad: 'scroll',
      progressiveLoadScrollMargin: 300,
      paginationSize: BLOCK,
      sortMode: 'remote',
      columns: [],
    };
    // Built a tick later: a mount torn down at once (StrictMode) builds
    // nothing, so no load of a destroyed grid is left running.
    let built: Tabulator | null = null;
    /** Tabulator builds on its own timer: torn down before, destroy once built. */
    let isBuilt = false;
    const timer = setTimeout(() => {
      const instance = new Tabulator(root, options);
      built = g = instance;
      grid.current = instance;
      instance.on('dataSorting', () => {
        sorting += 1;
      });
      instance.on('tableBuilt', () => {
        isBuilt = true;
        if (disposed) {
          instance.destroy();
          return;
        }
        roles();
      });
    }, 0);
    // ARIA: Tabulator makes its root the grid, around a focusable scroll box
    // that is no row. The scroll box becomes the grid, owning the header.
    const roles = () => {
      const holder = root.querySelector<HTMLElement>('.tabulator-tableholder');
      const header = root.querySelector<HTMLElement>('.tabulator-header');
      if (!holder || !header) return;
      root.removeAttribute('role');
      header.id ||= `${gridName}-header`;
      holder.setAttribute('role', 'grid');
      holder.setAttribute('aria-owns', header.id);
      holder.setAttribute('aria-label', t('btn_opt_attribute_table'));
    };
    return () => {
      clearTimeout(timer);
      abort.abort();
      disposed = true;
      if (built) {
        if (grid.current === built) grid.current = null;
        if (isBuilt) built.destroy();
      }
      root.remove();
    };
    // One grid per window (keyed by view) and filter state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey]);

  const title = resolveText(view.title, language).text || view.id;
  const vw = typeof window === 'undefined' ? 1600 : window.innerWidth;
  const vh = typeof window === 'undefined' ? 1000 : window.innerHeight;
  return (
    <FloatingWindow
      data-slot="attribute-table"
      focusRequest={focusRequest}
      title={
        <>
          {t('btn_opt_attribute_table')}{' '}
          <span className="text-muted-foreground italic">{title}</span>
        </>
      }
      aside={
        total !== null ? (
          <span role="status">{t('app_table_rows', { count: total })}</span>
        ) : undefined
      }
      onClose={onClose}
      initial={{
        x: Math.max(15, Math.round(vw * 0.3)),
        y: 60,
        width: Math.min(900, vw - 30),
        height: Math.round(vh * 0.6),
      }}
      minWidth={360}
      minHeight={240}
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            {t('btn_close')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            aria-disabled="true"
            title={t('app_coming_soon')}
            className="aria-disabled:opacity-50">
            {t('btn_edit_table_modal_export_csv')}
          </Button>
        </>
      }>
      {failed && (
        <p role="alert" className="px-4 py-2 text-small text-destructive">
          {t('app_table_error')}
        </p>
      )}
      <div className="relative min-h-0 flex-1">
        {/* A definite box: Tabulator sizes itself to 100% of it. */}
        <div ref={host} data-slot="attribute-table-grid" className="absolute inset-0" />
      </div>
    </FloatingWindow>
  );
}
