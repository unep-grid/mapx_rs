// SPDX-License-Identifier: GPL-3.0-or-later
// Raster views (docs/views.md, "Raster views"): the tile URLs of
// `data.source` (XYZ, TMS or WMS with `{bbox-epsg-3857}`), drawn as a
// MapLibre raster source with the source options legacy passed on (tile
// size, scheme, bounds, zooms), and the legend image of the view. Only
// https URLs are kept on an https page (http ones would be blocked), http(s)
// otherwise. A view that legacy routed through its mirror proxy
// (`useMirror`) is not drawn: the mirror is not served yet (PLAN, open
// question), and reaching the upstream host directly would expose the
// viewer to it.
import type { LayerSpecification, RasterSourceSpecification } from 'maplibre-gl';

import type { I18nText } from '../views/types';

export interface RasterSpec {
  tiles: string[];
  /** Legacy passed the source on: MapLibre's default, 512, when absent. */
  tileSize: number;
  scheme: 'xyz' | 'tms';
  /** [west, south, east, north], degrees. */
  bounds: [number, number, number, number] | null;
  minzoom: number;
  maxzoom: number;
  /** Legend image URL, or null. */
  legend: string | null;
  /** Legacy `legendTitles`: text by language. */
  legendTitle: I18nText;
  /** Legacy `useMirror`: the tiles need the mirror proxy; not drawn yet. */
  mirror: boolean;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

/** A web URL usable from the page (`secure`: https only), or null. */
function webUrl(v: unknown, secure: boolean): string | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  try {
    const url = new URL(v.trim());
    const ok = url.protocol === 'https:' || (!secure && url.protocol === 'http:');
    return ok ? v.trim() : null;
  } catch {
    return null;
  }
}

function decodeBounds(v: unknown): [number, number, number, number] | null {
  if (!Array.isArray(v) || v.length !== 4) return null;
  const [w, s, e, n] = v.map(finite);
  if (
    w === null ||
    s === null ||
    e === null ||
    n === null ||
    w === undefined ||
    s === undefined ||
    e === undefined ||
    n === undefined ||
    s >= n ||
    w < -180 ||
    e > 180 ||
    s < -90 ||
    n > 90
  )
    return null;
  return [w, s, e, n];
}

export function decodeRaster(
  data: Record<string, unknown>,
  secure = typeof window !== 'undefined' && window.location.protocol === 'https:',
): RasterSpec | null {
  const source = isObject(data.source) ? data.source : null;
  if (!source || !Array.isArray(source.tiles)) return null;
  const tiles = [
    ...new Set(source.tiles.map((u) => webUrl(u, secure)).filter((u): u is string => u !== null)),
  ];
  if (tiles.length === 0) return null;
  const titles: Record<string, string> = {};
  if (isObject(source.legendTitles)) {
    for (const [lang, text] of Object.entries(source.legendTitles)) {
      if (typeof text === 'string' && text.trim()) titles[lang] = text.trim();
    }
  }
  const size = finite(
    typeof source.tileSize === 'string' ? Number(source.tileSize) : source.tileSize,
  );
  const minzoom = finite(source.minzoom);
  const maxzoom = finite(source.maxzoom);
  return {
    tiles,
    tileSize: size !== null && size >= 64 && size <= 2048 ? size : 512,
    scheme: source.scheme === 'tms' ? 'tms' : 'xyz',
    bounds: decodeBounds(source.bounds),
    minzoom: minzoom !== null && minzoom >= 0 && minzoom <= 24 ? minzoom : 0,
    maxzoom: maxzoom !== null && maxzoom >= 0 && maxzoom <= 24 ? maxzoom : 22,
    legend: webUrl(source.legend, secure),
    legendTitle: titles,
    mirror: source.useMirror === true,
  };
}

export function rasterSource(spec: RasterSpec): RasterSourceSpecification {
  return {
    type: 'raster',
    tiles: spec.tiles,
    tileSize: spec.tileSize,
    scheme: spec.scheme,
    minzoom: spec.minzoom,
    maxzoom: Math.max(spec.maxzoom, spec.minzoom),
    ...(spec.bounds ? { bounds: spec.bounds } : {}),
  };
}

export function rasterLayer(id: string, source: string): LayerSpecification {
  return { id, type: 'raster', source };
}
