// SPDX-License-Identifier: GPL-3.0-or-later
// The layers of the built-in zartigl catalog, for the pickers (view editor,
// later the explorer): loaded on first use, searched as one types.
import type { CatalogEntry, LayerStyle } from '@fxi/zartigl/catalog';

export interface CatalogLayer {
  id: string;
  /** Title by language. */
  title: Readonly<Record<string, string>>;
  category: string;
  /** `vector`: a flow (u, v), drawn as particles too; `scalar`: one value. */
  kind: 'scalar' | 'vector';
  /** Source types it offers (`geovideo`, `zarr`, `wmts`), in catalog order, once each. */
  sources: readonly string[];
  /** Layer's own resolved style (engine defaults + catalog defaults). */
  baseStyle: LayerStyle;
}

const load = () => import('@fxi/zartigl/catalog');

const toLayer = (e: CatalogEntry, baseStyle: LayerStyle): CatalogLayer => ({
  id: e.id,
  title: e.title,
  category: e.category,
  kind: e.kind,
  sources: [...new Set(e.sources.map((s) => s.type))],
  baseStyle,
});

/** Layers matching `text` (title, tags, category), at most `max`. */
export async function searchLayers(text: string, max = 30): Promise<CatalogLayer[]> {
  const { catalog, resolveEntryStyle, searchCatalog } = await load();
  const found = text.trim() ? searchCatalog(text.trim()) : catalog.layers;
  return found.slice(0, max).map((e) => toLayer(e, resolveEntryStyle(e)));
}

/** A layer by id or alias; null when the catalog has none. */
export async function catalogLayer(id: string): Promise<CatalogLayer | null> {
  const { getCatalogEntry, resolveEntryStyle } = await load();
  const e = getCatalogEntry(id);
  return e ? toLayer(e, resolveEntryStyle(e)) : null;
}
