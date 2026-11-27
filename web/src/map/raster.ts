// SPDX-License-Identifier: GPL-3.0-or-later
// Raster views (docs/views.md, "Raster views"): the tile URLs of
// `data.source` (XYZ or WMS with `{bbox-epsg-3857}`), drawn as a MapLibre
// raster source, and the legend image of the view. URLs other than http(s)
// are dropped. Legacy also routed some sources through a mirror proxy
// (`useMirror`): not served yet (PLAN, open question).
import type { LayerSpecification, RasterSourceSpecification } from 'maplibre-gl';

import type { I18nText } from '../views/types';

export interface RasterSpec {
  tiles: string[];
  tileSize: 256 | 512;
  /** Legend image URL, or null. */
  legend: string | null;
  /** Legacy `legendTitles`: text by language. */
  legendTitle: I18nText;
  /** Legacy `useMirror`: tiles need the mirror proxy (not served yet). */
  mirror: boolean;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** An http(s) URL, or null. */
function webUrl(v: unknown): string | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  try {
    const url = new URL(v.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? v.trim() : null;
  } catch {
    return null;
  }
}

export function decodeRaster(data: Record<string, unknown>): RasterSpec | null {
  const source = isObject(data.source) ? data.source : null;
  if (!source || !Array.isArray(source.tiles)) return null;
  const tiles = [...new Set(source.tiles.map(webUrl).filter((u): u is string => u !== null))];
  if (tiles.length === 0) return null;
  const titles: Record<string, string> = {};
  if (isObject(source.legendTitles)) {
    for (const [lang, text] of Object.entries(source.legendTitles)) {
      if (typeof text === 'string' && text.trim()) titles[lang] = text.trim();
    }
  }
  return {
    tiles,
    tileSize: source.tileSize === 512 || source.tileSize === '512' ? 512 : 256,
    legend: webUrl(source.legend),
    legendTitle: titles,
    mirror: source.useMirror === true,
  };
}

export function rasterSource(spec: RasterSpec): RasterSourceSpecification {
  return { type: 'raster', tiles: spec.tiles, tileSize: spec.tileSize };
}

export function rasterLayer(id: string, source: string): LayerSpecification {
  return { id, type: 'raster', source };
}
