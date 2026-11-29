// SPDX-License-Identifier: GPL-3.0-or-later
// Shapes of local views (files dropped on the map), without dependencies:
// the views types and the e2e checks import them.

/** Formats read in the browser, by extension (legacy list). */
export type LocalFormat = 'geojson' | 'kml' | 'gpx' | 'zip';
/** What a view draws: one family per file (legacy refused mixed types). */
export type GeometryFamily = 'point' | 'line' | 'polygon';
/** [west, south, east, north], degrees. */
export type LocalExtent = [number, number, number, number];

export type LocalError =
  | 'unsupported_format'
  | 'too_large'
  | 'invalid_file'
  | 'no_features'
  | 'mixed_geometry'
  | 'out_of_range'
  | 'shapefile_incomplete'
  | 'no_crs'
  | 'timeout'
  | 'project_changed';

/** What a local view is without its features: listed with the project, its data read only when shown. */
export interface LocalSummary {
  geometry: GeometryFamily;
  extent: LocalExtent;
  /** Property names, in order of first appearance. */
  attributes: string[];
  count: number;
}

/** A checked file, as the parser makes it (in a worker). */
export interface LocalData extends LocalSummary {
  geojson: FeatureCollection;
}

/**
 * A checked file as the page gets it: its summary and its features as
 * GeoJSON text in a Blob. A Blob crosses from the worker, into IndexedDB
 * and to the map (a URL its worker fetches) without being copied or parsed
 * on the main thread.
 */
export interface LocalPacked extends LocalSummary {
  blob: Blob;
}

export type Packed = { ok: true; data: LocalPacked } | { ok: false; error: LocalError };

export type Parsed = { ok: true; data: LocalData } | { ok: false; error: LocalError };

export interface Feature {
  type: 'Feature';
  properties: Record<string, unknown>;
  geometry: Geometry;
}
export interface FeatureCollection {
  type: 'FeatureCollection';
  features: Feature[];
}
export type Geometry = { type: string; coordinates: unknown };
