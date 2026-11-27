// SPDX-License-Identifier: GPL-3.0-or-later
// Map settings of a project (docs/projects.md, "Map settings on open"): the
// stored legacy shapes decoded once, and what the map does with them.
import { BOUNDARY_TYPES, type BoundaryType } from './settings';

/** [west, south, east, north], degrees. */
export type Extent = readonly [number, number, number, number];

export interface ProjectPosition {
  zoom: number | null;
  lat: number | null;
  lng: number | null;
  pitch: number | null;
  bearing: number | null;
  /** Null unless the four sides are numbers with south below north. */
  extent: Extent | null;
  fitToBounds: boolean;
  useMaxBounds: boolean;
}

export interface ProjectMap {
  position: ProjectPosition | null;
  /** Opens on the globe (legacy projection `globe`). */
  globe: boolean;
  /** The globe button is off for this project (legacy `disableGlobe`). */
  disableGlobe: boolean;
  boundaryType: BoundaryType;
  /** ISO 3166 alpha-3 codes to highlight; empty: none. */
  countries: string[];
  /** Default theme id, applied later by the theme manager. */
  theme: string | null;
}

export const DEFAULT_PROJECT_MAP: ProjectMap = {
  position: null,
  globe: false,
  disableGlobe: false,
  boundaryType: 'un',
  countries: [],
  theme: null,
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function decodePosition(raw: unknown): ProjectPosition | null {
  if (!isObject(raw)) return null;
  const [w, s, e, n] = [num(raw.w), num(raw.s), num(raw.e), num(raw.n)];
  const extent: Extent | null = w !== null && s !== null && e !== null && n !== null && s < n ? [w, s, e, n] : null;
  return {
    // One legacy project stores `zoom`.
    zoom: num(raw.z) ?? num(raw.zoom),
    lat: num(raw.lat),
    lng: num(raw.lng),
    pitch: num(raw.pitch),
    bearing: num(raw.bearing),
    extent,
    fitToBounds: raw.fitToBounds === true,
    useMaxBounds: raw.useMaxBounds === true,
  };
}

/** The map settings of a project item (fields `mapPosition`, `mapProjection`, `mapBoundaryType`, `countries`, `theme`). */
export function decodeProjectMap(raw: Record<string, unknown>): ProjectMap {
  const projection = isObject(raw.mapProjection) ? raw.mapProjection : {};
  return {
    position: decodePosition(raw.mapPosition),
    globe: projection.name === 'globe',
    disableGlobe: projection.disableGlobe === true,
    boundaryType: BOUNDARY_TYPES.find((b) => b === raw.mapBoundaryType) ?? 'un',
    countries: Array.isArray(raw.countries) ? raw.countries.filter((c): c is string => typeof c === 'string' && /^[A-Za-z]{3}$/.test(c)) : [],
    theme: typeof raw.theme === 'string' && raw.theme.trim() ? raw.theme : null,
  };
}

export type Camera =
  | { kind: 'fit'; bounds: [[number, number], [number, number]] }
  | { kind: 'jump'; center?: [number, number]; zoom?: number; pitch?: number; bearing?: number };

/** Where the map goes when the project opens; null: it stays. */
export function cameraOf(pos: ProjectPosition | null): Camera | null {
  if (!pos) return null;
  if (pos.fitToBounds && pos.extent) {
    const [w, s, e, n] = pos.extent;
    return { kind: 'fit', bounds: [[w, s], [e, n]] };
  }
  const jump: Camera = { kind: 'jump' };
  if (pos.lat !== null && pos.lng !== null) jump.center = [pos.lng, pos.lat];
  if (pos.zoom !== null) jump.zoom = pos.zoom;
  if (pos.pitch !== null) jump.pitch = pos.pitch;
  if (pos.bearing !== null) jump.bearing = pos.bearing;
  return Object.keys(jump).length > 1 ? jump : null;
}

/** Panning limit of the project, or null (none). */
export function maxBoundsOf(pos: ProjectPosition | null): [[number, number], [number, number]] | null {
  if (!pos?.useMaxBounds || !pos.extent) return null;
  const [w, s, e, n] = pos.extent;
  return [
    [w, s],
    [e, n],
  ];
}

/** The globe is offered unless the project turns it off or limits panning (legacy: an extent cannot hold a globe). */
export const globeAllowed = (m: ProjectMap): boolean => !m.disableGlobe && maxBoundsOf(m.position) === null;
