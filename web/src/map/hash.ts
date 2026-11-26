// SPDX-License-Identifier: GPL-3.0-or-later
// Map position in the URL hash: `#map=<zoom>/<lat>/<lng>[/<bearing>[/<pitch>]]`
// (docs/map.md). Other `&`-separated hash entries are kept untouched.

export interface MapPosition {
  zoom: number;
  lat: number;
  lng: number;
  /** Degrees, -180..180. */
  bearing: number;
  /** Degrees, 0..85. */
  pitch: number;
}

/** View used when the hash holds no valid position. */
export const DEFAULT_VIEW: MapPosition = { zoom: 2, lat: 20, lng: 10, bearing: 0, pitch: 0 };

/** MapLibre's largest zoom. */
export const MAX_ZOOM = 24;
export const MAX_PITCH = 85;

const KEY = 'map';
// Plain decimal numbers only: no exponent, no Infinity, no empty parts.
const NUMBER = /^-?\d+(\.\d+)?$/;

const entries = (hash: string): string[] => hash.replace(/^#/, '').split('&').filter(Boolean);

/** Position from a URL hash (with or without `#`); null when absent or invalid. */
export function parseMapHash(hash: string): MapPosition | null {
  const entry = entries(hash).find((e) => e.startsWith(`${KEY}=`));
  if (!entry) return null;
  const parts = entry.slice(KEY.length + 1).split('/');
  if (parts.length < 3 || parts.length > 5 || !parts.every((p) => NUMBER.test(p))) return null;
  const [zoom = 0, lat = 0, lng = 0, bearing = 0, pitch = 0] = parts.map(Number);
  const valid =
    zoom >= 0 &&
    zoom <= MAX_ZOOM &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180 &&
    Math.abs(bearing) <= 180 &&
    pitch >= 0 &&
    pitch <= MAX_PITCH;
  return valid ? { zoom, lat, lng, bearing, pitch } : null;
}

/**
 * Rounds to `digits` decimals as a plain decimal string (never exponent
 * notation such as 1e-7), without trailing zeros or negative zero.
 */
function fixed(value: number, digits: number): string {
  const text = value.toFixed(digits);
  const trimmed = text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
  return trimmed === '-0' ? '0' : trimmed;
}

/** Wraps a longitude into -180..180. */
const wrapLng = (lng: number): number => ((((lng + 180) % 360) + 360) % 360) - 180;

/** The `map=…` entry for a position; coordinate precision grows with zoom. */
export function formatMapHash(pos: MapPosition): string {
  // About one decimal per factor of ten in pixels per degree at this zoom.
  const digits = Math.max(0, Math.ceil((pos.zoom * Math.LN2 + Math.log(512 / 360)) / Math.LN10));
  const parts = [fixed(pos.zoom, 2), fixed(pos.lat, digits), fixed(wrapLng(pos.lng), digits)];
  const bearing = fixed(pos.bearing, 0);
  const pitch = fixed(pos.pitch, 1);
  if (bearing !== '0' || pitch !== '0') parts.push(bearing);
  if (pitch !== '0') parts.push(pitch);
  return `${KEY}=${parts.join('/')}`;
}

/** `hash` with its map entry set to `pos`, other entries kept in place. */
export function withMapHash(hash: string, pos: MapPosition): string {
  const next = formatMapHash(pos);
  const list = entries(hash);
  const i = list.findIndex((e) => e.startsWith(`${KEY}=`));
  if (i === -1) list.push(next);
  else list[i] = next;
  return `#${list.join('&')}`;
}
