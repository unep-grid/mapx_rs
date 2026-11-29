// SPDX-License-Identifier: GPL-3.0-or-later
// Files dropped on the map (docs/views.md, "Local views"), as legacy
// `mx_helper_map_dragdrop.js`: GeoJSON, KML, GPX and zipped shapefiles read in
// the browser (a shapefile needs its `.prj` and is reprojected from it),
// checked, summarized. Large files go through the source uploader
// (docs/uploads.md) instead.

import type {
  Feature,
  Geometry,
  GeometryFamily,
  LocalError,
  LocalFormat,
  Packed,
  Parsed,
} from './types';
import { ZipError, zipEntries, zipRead } from './zip';

export type {
  Feature,
  FeatureCollection,
  GeometryFamily,
  LocalData,
  LocalError,
  LocalExtent,
  LocalFormat,
  LocalPacked,
  LocalSummary,
  Packed,
  Parsed,
} from './types';

/** Legacy `upload_size_max`. */
export const LOCAL_MAX_BYTES = 200 * 1024 * 1024;
/** KML and GPX are read on the page (the DOM parser is not in workers): smaller. */
export const LOCAL_XML_MAX_BYTES = 20 * 1024 * 1024;
/** Bytes a zipped shapefile may inflate to, all its parts together. */
export const LOCAL_MAX_INFLATED = 400 * 1024 * 1024;

const EXTENSIONS: Record<string, LocalFormat> = {
  geojson: 'geojson',
  json: 'geojson',
  kml: 'kml',
  gpx: 'gpx',
  zip: 'zip',
};

export function formatOf(filename: string): LocalFormat | null {
  const dot = filename.lastIndexOf('.');
  if (dot < 0) return null;
  return EXTENSIONS[filename.slice(dot + 1).toLowerCase()] ?? null;
}

/** The largest file read for `format`. */
export const maxBytesOf = (format: LocalFormat): number =>
  format === 'kml' || format === 'gpx' ? LOCAL_XML_MAX_BYTES : LOCAL_MAX_BYTES;

/** A refusal with its code. */
class Refused extends Error {
  readonly code: LocalError;
  constructor(code: LocalError) {
    super(code);
    this.code = code;
  }
}

const FAMILY: Record<string, GeometryFamily> = {
  Point: 'point',
  MultiPoint: 'point',
  LineString: 'line',
  MultiLineString: 'line',
  Polygon: 'polygon',
  MultiPolygon: 'polygon',
};

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** A position: two finite numbers or more (an elevation is kept). */
function position(p: unknown, visit: (lng: number, lat: number) => void): boolean {
  if (!Array.isArray(p) || p.length < 2) return false;
  const [lng, lat] = p as unknown[];
  if (
    typeof lng !== 'number' ||
    typeof lat !== 'number' ||
    !Number.isFinite(lng) ||
    !Number.isFinite(lat)
  )
    return false;
  visit(lng, lat);
  return true;
}

/** A line: two positions at least. */
const line = (l: unknown, visit: (lng: number, lat: number) => void): boolean =>
  Array.isArray(l) && l.length >= 2 && l.every((p) => position(p, visit));

/** A ring: four positions at least, closed. */
function ring(r: unknown, visit: (lng: number, lat: number) => void): boolean {
  if (!Array.isArray(r) || r.length < 4 || !r.every((p) => position(p, visit))) return false;
  const [a, b] = [r[0] as number[], r[r.length - 1] as number[]];
  return a[0] === b[0] && a[1] === b[1];
}

const polygon = (p: unknown, visit: (lng: number, lat: number) => void): boolean =>
  Array.isArray(p) && p.length >= 1 && p.every((r) => ring(r, visit));

/** Checks the coordinates of a geometry of `type`, visiting its positions. */
function validGeometry(
  type: string,
  c: unknown,
  visit: (lng: number, lat: number) => void,
): boolean {
  const many = (check: (x: unknown, v: typeof visit) => boolean) =>
    Array.isArray(c) && c.length >= 1 && c.every((x) => check(x, visit));
  switch (type) {
    case 'Point':
      return position(c, visit);
    case 'MultiPoint':
      return many(position);
    case 'LineString':
      return line(c, visit);
    case 'MultiLineString':
      return many(line);
    case 'Polygon':
      return polygon(c, visit);
    case 'MultiPolygon':
      return many(polygon);
    default:
      return false;
  }
}

/** Names of the built-in object members: a property named so would shadow them in the renderer. */
const RESERVED = new Set(Object.getOwnPropertyNames(Object.prototype));
/** A key the renderer keeps for itself: the built-in members, and `$` names (MapLibre's own, `$name` in its worker transfers). */
const reserved = (key: string): boolean => RESERVED.has(key) || key.startsWith('$');

/**
 * Properties as the map and the store can hold them: primitive values (an
 * object or array becomes its JSON text, as vector tiles do), keys that
 * would shadow built-in members, or start with `$`, renamed with a leading underscore.
 */
export function cleanProperties(p: unknown): Record<string, unknown> {
  if (!isObject(p)) return {};
  const entries: [string, unknown][] = [];
  const used = new Set<string>();
  for (const [k, v] of Object.entries(p)) {
    let key = k;
    while (reserved(key) || used.has(key)) key = `_${key}`;
    used.add(key);
    entries.push([key, v === null || typeof v !== 'object' ? v : JSON.stringify(v)]);
  }
  // Defined, never assigned: `__proto__` stays a plain key.
  return Object.fromEntries(entries);
}

/** Features of a GeoJSON object (collection, feature or bare geometry); null when it is none. */
function featuresOf(value: unknown): unknown[] | null {
  if (!isObject(value)) return null;
  if (value.type === 'FeatureCollection')
    return Array.isArray(value.features) ? value.features : null;
  if (value.type === 'Feature') return [value];
  if (typeof value.type === 'string' && 'coordinates' in value)
    return [{ type: 'Feature', properties: {}, geometry: value }];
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
  const visit = (lng: number, lat: number) => {
    w = Math.min(w, lng);
    e = Math.max(e, lng);
    s = Math.min(s, lat);
    n = Math.max(n, lat);
  };
  for (const f of raw) {
    if (!isObject(f)) return { ok: false, error: 'invalid_file' };
    const g = f.geometry;
    // No geometry, or a collection: nothing to draw (left out).
    if (!isObject(g) || typeof g.type !== 'string' || !(g.type in FAMILY)) continue;
    if (!validGeometry(g.type, g.coordinates, visit)) return { ok: false, error: 'invalid_file' };
    families.add(FAMILY[g.type] as GeometryFamily);
    const properties = cleanProperties(f.properties);
    for (const k of Object.keys(properties)) {
      if (!seen.has(k)) {
        seen.add(k);
        attributes.push(k);
      }
    }
    features.push({
      type: 'Feature',
      properties,
      geometry: { type: g.type, coordinates: g.coordinates } as Geometry,
    });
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
  if (doc.getElementsByTagName('parsererror').length > 0) throw new Refused('invalid_file');
  return format === 'kml' ? kml(doc) : gpx(doc);
}

/**
 * A zipped shapefile to GeoJSON, as legacy: the first `.shp` with its
 * `.dbf` and `.prj` (required; reprojected from it) and optional `.cpg`,
 * read within the inflate budget. Other members are not read.
 */
async function fromZip(buffer: ArrayBuffer): Promise<unknown> {
  const bytes = new Uint8Array(buffer);
  let entries;
  try {
    entries = zipEntries(bytes).filter(
      (e) => !e.name.includes('__MACOSX') && !e.name.endsWith('/'),
    );
  } catch {
    throw new Refused('invalid_file');
  }
  const shp = entries.find((e) => e.name.toLowerCase().endsWith('.shp'));
  if (!shp) throw new Refused('shapefile_incomplete');
  const base = shp.name.slice(0, -4).toLowerCase();
  const part = (ext: string) => entries.find((e) => e.name.toLowerCase() === `${base}.${ext}`);
  const [dbf, prj, cpg] = [part('dbf'), part('prj'), part('cpg')];
  if (!dbf) throw new Refused('shapefile_incomplete');
  if (!prj) throw new Refused('no_crs');
  let left = LOCAL_MAX_INFLATED;
  const read = async (entry: typeof shp) => {
    try {
      const out = await zipRead(bytes, entry, left);
      left -= out.byteLength;
      return out;
    } catch (e) {
      throw new Refused(
        e instanceof ZipError && e.message === 'too large' ? 'too_large' : 'invalid_file',
      );
    }
  };
  const decoder = new TextDecoder();
  const prjText = decoder.decode(await read(prj));
  const proj4 = (await import('proj4')).default;
  try {
    proj4(prjText);
  } catch {
    throw new Refused('no_crs');
  }
  const cpgText = cpg ? decoder.decode(await read(cpg)) : undefined;
  const [shpBytes, dbfBytes] = [await read(shp), await read(dbf)];
  const { combine, parseDbf, parseShp } = await import('shpjs');
  return combine([parseShp(shpBytes, prjText), parseDbf(dbfBytes, cpgText)]);
}

/** Checks and summarizes the bytes of a file named `name` (already read, within its limit). */
export async function parseLocalBytes(name: string, bytes: ArrayBuffer): Promise<Parsed> {
  const format = formatOf(name);
  if (!format) return { ok: false, error: 'unsupported_format' };
  let value: unknown;
  try {
    if (format === 'zip') value = await fromZip(bytes);
    else {
      const text = new TextDecoder().decode(bytes);
      value = format === 'geojson' ? JSON.parse(text) : await fromXml(text, format);
    }
  } catch (e) {
    return { ok: false, error: e instanceof Refused ? e.code : 'invalid_file' };
  }
  return summarize(value);
}

/** A refusal before reading: the format and the size limit; null when the file may be read. */
export function refusalOf(file: Pick<File, 'name' | 'size'>): LocalError | null {
  const format = formatOf(file.name);
  if (!format) return 'unsupported_format';
  return file.size > maxBytesOf(format) ? 'too_large' : null;
}

/** Reads, checks and summarizes a dropped file. */
export async function parseLocalFile(file: File): Promise<Parsed> {
  const refused = refusalOf(file);
  if (refused) return { ok: false, error: refused };
  return parseLocalBytes(file.name, await file.arrayBuffer());
}

/** The checked features as GeoJSON text in a Blob, with their summary (done in the worker: the page never holds the objects). */
export function pack(r: Parsed): Packed {
  if (!r.ok) return r;
  const { geojson, ...summary } = r.data;
  return {
    ok: true,
    data: {
      ...summary,
      blob: new Blob([JSON.stringify(geojson)], { type: 'application/geo+json' }),
    },
  };
}
