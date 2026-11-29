// SPDX-License-Identifier: MIT
// Ported from mapx-style (https://github.com/unep-grid/mapx-style), Copyright (c) 2026 UNEP/GRID-Geneva; see ./NOTICE.md.
/**
 * The colour formats the MapX themes use: `rgb(r,g,b)` and `rgba(r,g,b,a)`,
 * channels 0–255, alpha 0–1. Replaces the chroma-js calls of the original.
 */

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const RGB_RE = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i;

const channel = (v: number) => Number.isFinite(v) && v >= 0 && v <= 255;
const unit = (v: number) => Number.isFinite(v) && v >= 0 && v <= 1;

/** Parses `rgb()` / `rgba()`; null for anything else or out-of-range values. */
export function parseColor(value: string): Rgba | null {
  const m = RGB_RE.exec(value.trim());
  if (!m) return null;
  const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const a = m[4] === undefined ? 1 : Number(m[4]);
  const isRgba = value.trim().toLowerCase().startsWith('rgba');
  if (isRgba !== (m[4] !== undefined)) return null;
  return channel(r) && channel(g) && channel(b) && unit(a) ? { r, g, b, a } : null;
}

export const isColor = (value: unknown): value is string =>
  typeof value === 'string' && parseColor(value) !== null;

/** CSS text: `rgb(r, g, b)` when opaque, else `rgba(r, g, b, a)`. */
export function formatColor({ r, g, b, a }: Rgba): string {
  const rgb = `${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}`;
  return a >= 1 ? `rgb(${rgb})` : `rgba(${rgb}, ${Number(a.toFixed(3))})`;
}

/** The colour with another alpha; null when `value` does not parse. */
export function withAlpha(value: string, alpha: number): string | null {
  const c = parseColor(value);
  return c ? formatColor({ ...c, a: Math.min(1, Math.max(0, alpha)) }) : null;
}
