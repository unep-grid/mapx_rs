// SPDX-License-Identifier: GPL-3.0-or-later
// Files dropped on the map (docs/views.md, "Local views"), as legacy
// `mx_helper_map_dragdrop.js`: GeoJSON, KML, GPX and zipped shapefiles read in
// the browser (a shapefile reprojected from its `.prj`), checked, summarized.
// Large files go through the source uploader (docs/uploads.md) instead.

import type { Feature, Geometry, GeometryFamily, LocalFormat, Parsed } from './types';

export type { Feature, FeatureCollection, GeometryFamily, LocalData, LocalError, LocalExtent, LocalFormat, Parsed } from './types';

/** Legacy `upload_size_max`. */
export const LOCAL_MAX_BYTES = 200 * 1024 * 1024;

const EXTENSIONS: Record<string, LocalFormat> = { geojson: 'geojson', json: 'geojson', kml: 'kml', gpx: 'gpx', zip: 'zip' };

export function formatOf(filename: string): LocalFormat | null {
  const dot = filename.lastIndexOf('.');
  if (dot < 0) return null;
  return EXTENSIONS[filename.slice(dot + 1).toLowerCase()] ?? null;
}

const FAMILY: Record<string, GeometryFamily> = {
  Point: 'point',
  MultiPoint: 'point',
  LineString: 'line',
  MultiLineString: 'line',
  Polygon: 'polygon',
  MultiPolygon: 'polygon',
};

/** Nesting depth of the coordinates of each geometry type. */
const DEPTH: Record<string, number> = { Point: 0, MultiPoint: 1, LineString: 1, MultiLineString: 2, Polygon: 2, MultiPolygon: 3 };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Visits the positions of `coords` at `depth`; false when the shape is wrong. */
function eachPosition(coords: unknown, depth: number, visit: (lng: number, lat: number) => void): boolean {
  if (!Array.isArray(coords)) return false;
  if (depth === 0) {
    const [lng, lat] = coords as unknown[];
    if (typeof lng !== 'number' || typeof lat !== 'number' || !Number.isFinite(lng) || !Number.isFinite(lat)) return false;
    visit(lng, lat);
    return true;
  }
  return coords.every((c) => eachPosition(c, depth - 1, visit));
}

/** Features of a GeoJSON object (collection, feature or bare geometry); null when it is none. */
function featuresOf(value: unknown): unknown[] | null {
  if (!isObject(value)) return null;
  if (value.type === 'FeatureCollection') return Array.isArray(value.features) ? value.features : null;
  if (value.type === 'Feature') return [value];
  if (typeof value.type === 'string' && 'coordinates' in value) return [{ type: 'Feature', properties: {}, geometry: value }];
  return null;
}

/** Checks a GeoJSON object and summarizes it (legacy worker: validation, family, extent, attributes). */
export function summarize(value: unknown): Parsed {
  const raw = featuresOf(value);
  if (!raw) return { ok: false, error: 'invalid_file' };
  const features: Feature[] = [];
  const attributes: string[] = [];
  const seen = new Set<string>();
  const families = new Set<GeometryFamily>();
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const f of raw) {
    if (!isObject(f)) return { ok: false, error: 'invalid_file' };
    const g = f.geometry;
    // No geometry, or a collection: nothing to draw (legacy filled those in; here they are left out).
    if (!isObject(g) || typeof g.type !== 'string' || !(g.type in FAMILY)) continue;
    const ok = eachPosition(g.coordinates, DEPTH[g.type] ?? 0, (lng, lat) => {
      w = Math.min(w, lng);
      e = Math.max(e, lng);
      s = Math.min(s, lat);
      n = Math.max(n, lat);
    });
    if (!ok) return { ok: false, error: 'invalid_file' };
    families.add(FAMILY[g.type] as GeometryFamily);
    const properties = isObject(f.properties) ? f.properties : {};
    for (const k of Object.keys(properties)) {
      if (!seen.has(k)) {
        seen.add(k);
        attributes.push(k);
      }
    }
    features.push({ type: 'Feature', properties, geometry: g as Geometry });
  }
  if (features.length === 0 || !Number.isFinite(w)) return { ok: false, error: 'no_features' };
  if (families.size > 1) return { ok: false, error: 'mixed_geometry' };
  if (w < -180 || e > 180 || s < -90 || n > 90) return { ok: false, error: 'out_of_range' };
  return {
    ok: true,
    data: {
      geojson: { type: 'FeatureCollection', features },
      geometry: [...families][0] as GeometryFamily,
      extent: [w, s, e, n],
      attributes,
      count: features.length,
    },
  };
}

/** XML (KML, GPX) to GeoJSON, as legacy (togeojson). */
async function fromXml(text: string, format: 'kml' | 'gpx'): Promise<unknown> {
  const { kml, gpx } = await import('@tmcw/togeojson');
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) throw new Error('xml');
  return format === 'kml' ? kml(doc) : gpx(doc);
}

/** A zipped shapefile to GeoJSON, reprojected from its `.prj` (shpjs); the first layer. */
async function fromZip(bytes: ArrayBuffer): Promise<unknown> {
  const { parseZip } = await import('shpjs');
  const out = await parseZip(bytes);
  return Array.isArray(out) ? out[0] : out;
}

/** Reads, checks and summarizes a dropped file. */
export async function parseLocalFile(file: File): Promise<Parsed> {
  const format = formatOf(file.name);
  if (!format) return { ok: false, error: 'unsupported_format' };
  if (file.size > LOCAL_MAX_BYTES) return { ok: false, error: 'too_large' };
  let value: unknown;
  try {
    if (format === 'zip') value = await fromZip(await file.arrayBuffer());
    else if (format === 'geojson') value = JSON.parse(await file.text());
    else value = await fromXml(await file.text(), format);
  } catch {
    return { ok: false, error: 'invalid_file' };
  }
  return summarize(value);
}
