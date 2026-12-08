// SPDX-License-Identifier: GPL-3.0-or-later
// WMS GetFeatureInfo query around a clicked map point (pixel bbox -> EPSG:3857 bbox).
import type { MaplibreMap } from './context';

const EARTH_HALF_CIRCUMFERENCE = 20037508.342789244;
const MAX_MERCATOR_LAT = 85.05112877980659;
const WMS_TIMEOUT_MS = 5000;

/** Projects WGS84 [lng, lat] to EPSG:3857 WebMercator meters [x, y]. */
export function lngLatToMercator(lng: number, lat: number): [number, number] {
  const clampedLat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
  const x = (lng * EARTH_HALF_CIRCUMFERENCE) / 180;
  const rad = (clampedLat * Math.PI) / 180;
  const y = (Math.log(Math.tan(Math.PI / 4 + rad / 2)) * EARTH_HALF_CIRCUMFERENCE) / Math.PI;
  return [x, y];
}

/**
 * Builds a WMS GetFeatureInfo URL from a raster view's tile URL template and an
 * EPSG:3857 bounding box around the clicked pixel. Returns null if the URL is not a
 * valid WMS template with a `layers` parameter.
 */
export function buildWmsFeatureInfoUrl(
  tileUrl: string,
  bbox3857: readonly [minX: number, minY: number, maxX: number, maxY: number],
  sizePx: number,
): string | null {
  let parsed: URL;
  try {
    parsed = new URL(tileUrl.replace(/\{[^}]*\}/g, '0'));
  } catch {
    return null;
  }

  // Case-insensitive lookup of existing query parameters.
  const lookup = (key: string): string | null => {
    const lower = key.toLowerCase();
    for (const [k, v] of parsed.searchParams.entries()) {
      if (k.toLowerCase() === lower) return v;
    }
    return null;
  };

  const service = lookup('service');
  if (!service || !/wms/i.test(service)) return null;
  const layers = lookup('layers');
  if (!layers) return null;

  const version = lookup('version') ?? '1.1.1';
  const is130 = version.startsWith('1.3');
  const center = Math.floor(sizePx / 2);

  // Strip case variants of keys we are about to overwrite.
  const replaceKeys = new Set([
    'service',
    'request',
    'version',
    'layers',
    'query_layers',
    'info_format',
    'feature_count',
    'bbox',
    'width',
    'height',
    'srs',
    'crs',
    'x',
    'y',
    'i',
    'j',
  ]);
  for (const key of [...parsed.searchParams.keys()]) {
    if (replaceKeys.has(key.toLowerCase())) parsed.searchParams.delete(key);
  }

  parsed.searchParams.set('SERVICE', 'WMS');
  parsed.searchParams.set('REQUEST', 'GetFeatureInfo');
  parsed.searchParams.set('VERSION', version);
  parsed.searchParams.set('LAYERS', layers);
  parsed.searchParams.set('QUERY_LAYERS', layers);
  parsed.searchParams.set('INFO_FORMAT', 'application/json');
  parsed.searchParams.set('FEATURE_COUNT', '50');
  parsed.searchParams.set('WIDTH', String(sizePx));
  parsed.searchParams.set('HEIGHT', String(sizePx));
  parsed.searchParams.set('BBOX', bbox3857.join(','));
  if (is130) {
    parsed.searchParams.set('CRS', 'EPSG:3857');
    parsed.searchParams.set('I', String(center));
    parsed.searchParams.set('J', String(center));
  } else {
    parsed.searchParams.set('SRS', 'EPSG:3857');
    parsed.searchParams.set('X', String(center));
    parsed.searchParams.set('Y', String(center));
  }
  return parsed.toString();
}

/** Extracts attribute rows from a WMS GetFeatureInfo response body. */
export function parseWmsFeatureInfo(text: string, contentType: string): Record<string, unknown>[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  if (contentType.includes('json') || trimmed.startsWith('{')) {
    try {
      const json = JSON.parse(trimmed) as {
        features?: Array<{ properties?: Record<string, unknown> | null }>;
      };
      if (Array.isArray(json.features)) {
        return json.features
          .map((f) => f?.properties)
          .filter((p): p is Record<string, unknown> => Boolean(p && Object.keys(p).length > 0));
      }
    } catch {
      // Fall through to plain text fallback.
    }
  }

  // Ignore XML ServiceExceptionReport or empty HTML bodies.
  if (/<ServiceException|<!DOCTYPE|<html/i.test(trimmed)) return [];
  return [{ value: trimmed }];
}

/** Queries a WMS layer at `point` with a `±marginPx` pixel bounding box. */
export async function queryWmsFeatureInfo(
  tileUrl: string,
  map: Pick<MaplibreMap, 'unproject'>,
  point: readonly [number, number],
  marginPx: number,
  signal?: AbortSignal,
): Promise<Record<string, unknown>[]> {
  const sw = map.unproject([point[0] - marginPx, point[1] + marginPx]);
  const ne = map.unproject([point[0] + marginPx, point[1] - marginPx]);
  const [minX, minY] = lngLatToMercator(sw.lng, sw.lat);
  const [maxX, maxY] = lngLatToMercator(ne.lng, ne.lat);
  const sizePx = Math.max(3, marginPx * 2 + 1);
  const url = buildWmsFeatureInfoUrl(tileUrl, [minX, minY, maxX, maxY], sizePx);
  if (!url) return [];

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), WMS_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return [];
    const text = await res.text();
    return parseWmsFeatureInfo(text, res.headers.get('content-type') ?? '');
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', onAbort);
  }
}
