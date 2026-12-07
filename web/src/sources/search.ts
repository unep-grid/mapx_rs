// SPDX-License-Identifier: GPL-3.0-or-later
// The source search of a project (D-24, docs/views.md): the request of the
// one source picker to `GET /projects/{id}/sources/search`, its answer
// decoded, and how a source reads in the search browser.
import type { SearchPage, SearchRequest } from '@/components/search-browser';

export const SOURCE_TYPES = ['vector', 'tabular', 'join', 'external', 'pmtiles', 'cog'] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];
export const SOURCE_GEOMETRIES = ['point', 'line', 'polygon', 'unknown'] as const;
export type SourceGeometry = (typeof SOURCE_GEOMETRIES)[number];

/**
 * A source as the search gives it. Only `id` and `title` are sure: a source
 * read from a stored view (its id, maybe its titles) has no other fact.
 */
export interface SourceItem {
  id: string;
  title: Record<string, string>;
  type?: SourceType;
  /** Declared kinds of its geometry column (`unknown`: none declared). */
  geometry?: SourceGeometry[];
  editor?: { id: number; email: string | null } | null;
  /** ISO date. */
  modifiedAt?: string | null;
  /** Estimates of the planner; null: not known. */
  rows?: number | null;
  fields?: number | null;
  /** Size of a hosted file. */
  bytes?: number | null;
  /** Views of the project using it. */
  views?: number | null;
  tags?: string[];
  /** The caller edits it. */
  editable?: boolean;
}

/** What the matches of the text hold, whatever the other filters. */
export interface SourceFacets {
  type: Record<string, number>;
  geometry: Record<string, number>;
  tag: Record<string, number>;
  editor: { id: number; email: string | null; count: number }[];
}

/** What a picker searches among: fixed by its caller, not by the user. */
export interface SourceScope {
  project: string;
  /** Types listed (default: all); one only: no type filter is offered. */
  accept?: readonly SourceType[];
  /** Geometry kinds listed (a mask: polygons). */
  geometry?: readonly SourceGeometry[];
  /** `edit`: tables the caller edits; default: sources they read. */
  capability?: 'read' | 'edit';
  /** Ids never listed (the source being joined). */
  exclude?: readonly string[];
  /** Language of titles, for the sort. */
  lang?: string;
}

export type SourceSearch = (
  scope: SourceScope,
  request: SearchRequest,
  signal: AbortSignal,
) => Promise<SearchPage<SourceItem, SourceFacets>>;

/** Sort ids of the browser: a server sort and its direction. */
export const SOURCE_SORTS = {
  title: { sort: 'title', desc: false },
  recent: { sort: 'modified', desc: true },
  largest: { sort: 'rows', desc: true },
} as const;
export type SourceSort = keyof typeof SOURCE_SORTS;

/** Filter ids the user sets, as the query names them. */
const USER_FILTERS = ['type', 'geometry', 'editor', 'tag', 'from', 'to', 'rows_min', 'rows_max'];

/** The query string of a search (without `?`). */
export function sourceSearchQuery(scope: SourceScope, request: SearchRequest): string {
  const p = new URLSearchParams();
  if (request.text) p.set('q', request.text);
  // The scope of the caller, apart from the filters of the user: the server
  // lists and counts inside it, so a filter narrows it and never widens it.
  for (const type of scope.accept ?? []) p.append('accept', type);
  for (const kind of scope.geometry ?? []) p.append('accept_geometry', kind);
  const f = request.filters;
  for (const name of USER_FILTERS) {
    const value = f[name];
    if (value) p.set(name, value);
  }
  if (scope.capability === 'edit') p.set('capability', 'edit');
  for (const id of scope.exclude ?? []) p.append('exclude', id);
  const sort = SOURCE_SORTS[request.sort as SourceSort] ?? SOURCE_SORTS.title;
  if (sort.sort !== 'title') p.set('sort', sort.sort);
  if (sort.desc) p.set('desc', '1');
  if (scope.lang) p.set('lang', scope.lang);
  if (request.offset) p.set('offset', String(request.offset));
  return p.toString();
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const texts = (v: unknown): Record<string, string> =>
  isObject(v)
    ? Object.fromEntries(
        Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string'),
      )
    : {};
const count = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
const counts = (v: unknown): Record<string, number> =>
  isObject(v)
    ? Object.fromEntries(
        Object.entries(v).filter((e): e is [string, number] => typeof e[1] === 'number'),
      )
    : {};
const among = <V extends string>(known: readonly V[], v: unknown): V | undefined =>
  known.find((k) => k === v);
const person = (v: unknown): { id: number; email: string | null } | null =>
  isObject(v) && typeof v.id === 'number'
    ? { id: v.id, email: typeof v.email === 'string' ? v.email : null }
    : null;

function decodeItem(v: unknown): SourceItem[] {
  if (!isObject(v) || typeof v.id !== 'string') return [];
  return [
    {
      id: v.id,
      title: texts(v.title),
      type: among(SOURCE_TYPES, v.type),
      geometry: (Array.isArray(v.geometry) ? v.geometry : []).flatMap(
        (g) => among(SOURCE_GEOMETRIES, g) ?? [],
      ),
      editor: person(v.editor),
      modifiedAt: typeof v.modifiedAt === 'string' ? v.modifiedAt : null,
      rows: count(v.rows),
      fields: count(v.fields),
      bytes: count(v.bytes),
      views: count(v.views),
      tags: (Array.isArray(v.tags) ? v.tags : []).filter((t): t is string => typeof t === 'string'),
      editable: v.editable === true,
    },
  ];
}

/** The answer of the route; anything else: an empty page. */
export function decodeSourcePage(body: unknown): SearchPage<SourceItem, SourceFacets> {
  const b = isObject(body) ? body : {};
  const f = isObject(b.facets) ? b.facets : {};
  return {
    items: (Array.isArray(b.items) ? b.items : []).flatMap(decodeItem),
    total: count(b.total) ?? 0,
    next: count(b.next),
    facets: {
      type: counts(f.type),
      geometry: counts(f.geometry),
      tag: counts(f.tag),
      editor: (Array.isArray(f.editor) ? f.editor : []).flatMap((e) => {
        const who = person(e);
        const n = isObject(e) ? count(e.count) : null;
        return who && n !== null ? [{ ...who, count: n }] : [];
      }),
    },
  };
}

/** The search over the API; a refusal or a failure rejects (the browser says it). */
export function createSourceSearch(fetchFn: typeof fetch = (...a) => fetch(...a)): SourceSearch {
  return async (scope, request, signal) => {
    const url = `/api/projects/${encodeURIComponent(scope.project)}/sources/search`;
    const res = await fetchFn(`${url}?${sourceSearchQuery(scope, request)}`, {
      credentials: 'same-origin',
      signal,
    });
    if (!res.ok) throw new Error(`source search: ${res.status}`);
    return decodeSourcePage(await res.json());
  };
}

export const searchSources: SourceSearch = createSourceSearch();
