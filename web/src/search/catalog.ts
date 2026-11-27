// SPDX-License-Identifier: GPL-3.0-or-later
// Catalog of public views (docs/search.md): `GET /api/search/views`,
// decoded as untrusted; highlighted matches arrive between U+0002 and
// U+0003 (never markup) and are split into parts here.

export interface CatalogHit {
  id: string;
  type: string;
  /** Text with match marks (see `marked`). */
  title: string;
  abstract: string;
  project: { id: string; title: string };
}

export interface CatalogPage {
  hits: CatalogHit[];
  total: number;
  /** Matches by view type. */
  types: Record<string, number>;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export function decodeCatalog(body: unknown): CatalogPage | null {
  if (!isObject(body) || !Array.isArray(body.hits)) return null;
  const hits = body.hits.flatMap((h) => {
    if (!isObject(h) || !str(h.id)) return [];
    const p = isObject(h.project) ? h.project : {};
    return [{ id: str(h.id), type: str(h.type), title: str(h.title), abstract: str(h.abstract), project: { id: str(p.id), title: str(p.title) } }];
  });
  const types: Record<string, number> = {};
  if (isObject(body.types)) for (const [k, n] of Object.entries(body.types)) if (typeof n === 'number') types[k] = n;
  return { hits, total: typeof body.total === 'number' ? body.total : hits.length, types };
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
export const unmarked = (text: string): string => text.split('\u0002').join('').split('\u0003').join('');

export interface CatalogQuery {
  q: string;
  lang: string;
  type: string | null;
  offset: number;
  limit: number;
}

export async function searchCatalog(query: CatalogQuery, signal?: AbortSignal, fetchFn: typeof fetch = (...a) => fetch(...a)): Promise<CatalogPage | null> {
  const p = new URLSearchParams({ q: query.q, lang: query.lang, offset: String(query.offset), limit: String(query.limit) });
  if (query.type) p.set('type', query.type);
  try {
    const res = await fetchFn(`/api/search/views?${p}`, { credentials: 'same-origin', signal });
    return res.ok ? decodeCatalog(await res.json()) : null;
  } catch {
    return null;
  }
}
