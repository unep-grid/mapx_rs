// SPDX-License-Identifier: GPL-3.0-or-later
// Catalog of public views (docs/search.md): `GET /api/search/views`,
// decoded as untrusted; highlighted matches arrive between U+0002 and
// U+0003 (never markup) and are split into parts here. Filters as legacy:
// view types (any of them), keywords, GEMET terms and places (each one
// required), years the view's range overlaps.

export interface CatalogHit {
  id: string;
  type: string;
  /** Text with match marks (see `marked`). */
  title: string;
  abstract: string;
  project: { id: string; title: string };
  keywords: string[];
  gemet: string[];
  /** Place codes (ISO3, `m49_` regions); names in `CatalogPage.names`. */
  places: string[];
  /** First and last year the view covers. */
  years: [number, number] | null;
}

export type Counts = Record<string, number>;

export interface CatalogFacets {
  types: Counts;
  keywords: Counts;
  gemet: Counts;
  places: Counts;
}

export interface CatalogPage {
  hits: CatalogHit[];
  total: number;
  /** Offset of the next page (hits left out as revoked are counted). */
  next: number;
  /** Matches by value, given the query and the filters. */
  facets: CatalogFacets;
  /** Names of the places (hits and facets), in the language asked. */
  names: Record<string, string>;
}

export interface CatalogFilters {
  types: readonly string[];
  keywords: readonly string[];
  gemet: readonly string[];
  places: readonly string[];
  from: number | null;
  to: number | null;
}

export type FacetKey = 'types' | 'keywords' | 'gemet' | 'places';

export const NO_FILTERS: CatalogFilters = {
  types: [],
  keywords: [],
  gemet: [],
  places: [],
  from: null,
  to: null,
};

/** The filters with `value` of `key` on or off. */
export function toggled(f: CatalogFilters, key: FacetKey, value: string): CatalogFilters {
  const list = f[key];
  return { ...f, [key]: list.includes(value) ? list.filter((v) => v !== value) : [...list, value] };
}

/** How many filters are on (each value, each year bound). */
export const activeFilters = (f: CatalogFilters): number =>
  f.types.length +
  f.keywords.length +
  f.gemet.length +
  f.places.length +
  (f.from === null ? 0 : 1) +
  (f.to === null ? 0 : 1);

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== '') : [];
const year = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

function counts(v: unknown): Counts {
  const out: Counts = {};
  if (isObject(v)) for (const [k, n] of Object.entries(v)) if (typeof n === 'number') out[k] = n;
  return out;
}

export function decodeCatalog(body: unknown): CatalogPage | null {
  if (!isObject(body) || !Array.isArray(body.hits)) return null;
  const hits = body.hits.flatMap((h): CatalogHit[] => {
    if (!isObject(h) || !str(h.id)) return [];
    const p = isObject(h.project) ? h.project : {};
    const y =
      Array.isArray(h.years) && year(h.years[0]) && year(h.years[1])
        ? ([h.years[0], h.years[1]] as [number, number])
        : null;
    return [
      {
        id: str(h.id),
        type: str(h.type),
        title: str(h.title),
        abstract: str(h.abstract),
        project: { id: str(p.id), title: str(p.title) },
        keywords: strings(h.keywords),
        gemet: strings(h.gemet),
        places: strings(h.places),
        years: y,
      },
    ];
  });
  const f = isObject(body.facets) ? body.facets : {};
  const names: Record<string, string> = {};
  if (isObject(body.places))
    for (const [k, n] of Object.entries(body.places)) if (typeof n === 'string') names[k] = n;
  return {
    hits,
    total: typeof body.total === 'number' ? body.total : hits.length,
    next: typeof body.next === 'number' ? body.next : hits.length,
    facets: {
      types: counts(f.types),
      keywords: counts(f.keywords),
      gemet: counts(f.gemet),
      places: counts(f.places),
    },
    names,
  };
}

/** Parts of a marked text: `[text, matched]`, in order; unbalanced marks are dropped. */
export function marked(text: string): [string, boolean][] {
  const out: [string, boolean][] = [];
  let on = false;
  let buf = '';
  for (const c of text) {
    if (c === '\u0002' || c === '\u0003') {
      if (buf) out.push([buf, on]);
      buf = '';
      on = c === '\u0002';
    } else buf += c;
  }
  if (buf) out.push([buf, on]);
  return out;
}

/** The text without its marks. */
export const unmarked = (text: string): string =>
  text.split('\u0002').join('').split('\u0003').join('');

/** A place is a region (M49 code, or the world) rather than a country. */
export const isRegion = (code: string): boolean => code === 'WLD' || code.startsWith('m49_');

export interface CatalogQuery {
  q: string;
  lang: string;
  filters: CatalogFilters;
  offset: number;
  limit: number;
}

export async function searchCatalog(
  query: CatalogQuery,
  signal?: AbortSignal,
  fetchFn: typeof fetch = (...a) => fetch(...a),
): Promise<CatalogPage | null> {
  const p = new URLSearchParams({
    q: query.q,
    lang: query.lang,
    offset: String(query.offset),
    limit: String(query.limit),
  });
  const f = query.filters;
  for (const v of f.types) p.append('type', v);
  for (const v of f.keywords) p.append('keyword', v);
  for (const v of f.gemet) p.append('gemet', v);
  for (const v of f.places) p.append('place', v);
  if (f.from !== null) p.set('from', String(f.from));
  if (f.to !== null) p.set('to', String(f.to));
  try {
    const res = await fetchFn(`/api/search/views?${p}`, { credentials: 'same-origin', signal });
    return res.ok ? decodeCatalog(await res.json()) : null;
  } catch {
    return null;
  }
}
