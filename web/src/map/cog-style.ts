// SPDX-License-Identifier: GPL-3.0-or-later
// Hosted raster views (`vr`, docs/hosted.md, "Raster style"): the style of
// a COG, how a tile of it is named for the `cog://` protocol (cog-protocol.ts)
// and how a window of its values becomes pixels (in the worker,
// cog.worker.ts). Pure functions: no map, no DOM.

export interface CogStyle {
  /** One band through a palette, or an image (red, green, blue bands) as it is. */
  mode: 'band' | 'rgb';
  /** 1-based. */
  band: number;
  min: number;
  max: number;
  /** A palette id of `@fxi/zartigl` (palettes.ts). */
  palette: string;
  reverse: boolean;
  /** Log scale (min above zero). */
  log: boolean;
  /** Layer opacity, 0–1 (a paint property, not in the tiles). */
  opacity: number;
  /** Transparency of the ends of the ramp (`alphaFade` of zartigl), 0–1 each. */
  fade: { low: number; high: number } | null;
  /** Values not drawn, over the file's own nodata. */
  nodata: number | null;
}

export const DEFAULT_COG_STYLE: CogStyle = {
  mode: 'band',
  band: 1,
  min: 0,
  max: 1,
  palette: 'viridis',
  reverse: false,
  log: false,
  opacity: 1,
  fade: null,
  nodata: null,
};

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const unit = (v: unknown, fallback: number): number => {
  const n = num(v);
  return n === null ? fallback : Math.min(1, Math.max(0, n));
};

/** The style of a stored `vr` document (`data.style`); defaults where missing or broken. */
export function decodeCogStyle(data: Record<string, unknown>): CogStyle {
  const s = isObject(data.style) ? data.style : {};
  const d = DEFAULT_COG_STYLE;
  let min = num(s.min) ?? d.min;
  let max = num(s.max) ?? d.max;
  if (!(max > min)) [min, max] = [d.min, d.max];
  const band = num(s.band);
  const fade = isObject(s.fade) ? { low: unit(s.fade.low, 0), high: unit(s.fade.high, 0) } : null;
  return {
    mode: s.mode === 'rgb' ? 'rgb' : 'band',
    band: band !== null && Number.isInteger(band) && band >= 1 && band <= 16 ? band : d.band,
    min,
    max,
    palette: typeof s.palette === 'string' && s.palette ? s.palette : d.palette,
    reverse: s.reverse === true,
    log: s.log === true && min > 0,
    opacity: unit(s.opacity, 1),
    fade,
    nodata: num(s.nodata),
  };
}

/** The API body of the style (view_edit/raster_style.rs). */
export function encodeCogStyle(s: CogStyle): Record<string, unknown> {
  if (s.mode === 'rgb') return { mode: 'rgb', opacity: s.opacity };
  return { ...s };
}

/** The colouring part of a style, in tile URLs (no opacity: a paint property). */
const KEYS = ['mode', 'band', 'min', 'max', 'palette', 'reverse', 'log', 'fade', 'nodata'] as const;

/** Tile URL template of a COG file with a style: `cog://<file>/{z}/{x}/{y}?<style>`. */
export function cogTileUrl(file: string, s: CogStyle): string {
  const q = new URLSearchParams();
  for (const k of KEYS) q.set(k, JSON.stringify(s[k]));
  return `cog://${encodeURIComponent(file)}/{z}/{x}/{y}?${q.toString()}`;
}

export interface CogTile {
  file: string;
  z: number;
  x: number;
  y: number;
  style: CogStyle;
}

/** A tile URL of `cogTileUrl`, or null. */
export function parseCogTile(url: string): CogTile | null {
  const m = /^cog:\/\/([^/]+)\/(\d+)\/(\d+)\/(\d+)\?(.*)$/.exec(url);
  if (!m) return null;
  const [, file, z, x, y, query] = m;
  const q = new URLSearchParams(query);
  const raw: Record<string, unknown> = {};
  for (const k of KEYS) {
    const v = q.get(k);
    if (v === null) continue;
    try {
      raw[k] = JSON.parse(v);
    } catch {
      return null;
    }
  }
  return {
    file: decodeURIComponent(file ?? ''),
    z: Number(z),
    x: Number(x),
    y: Number(y),
    style: decodeCogStyle({ style: { ...raw, opacity: 1 } }),
  };
}

const HALF = 20037508.342789244;

/** The box of tile z/x/y in Web Mercator metres: [west, south, east, north]. */
export function tileBbox(z: number, x: number, y: number): [number, number, number, number] {
  const size = (2 * HALF) / 2 ** z;
  const west = -HALF + x * size;
  const north = HALF - y * size;
  return [west, north - size, west + size, north];
}

type Samples = ArrayLike<number>;

export interface ColorizeInput {
  /** The band drawn (band mode). */
  values: Samples;
  /** Red, green, blue (rgb mode). */
  rgb?: readonly [Samples, Samples, Samples];
  /** Alpha band of the file: 0 is not drawn. */
  mask?: Samples;
  /** The file's nodata (the style's own wins). */
  nodata: number | null;
  style: CogStyle;
  /** RGBA entries over the domain (`rampBytes` of zartigl: reversed and faded already). */
  lut: Uint8Array;
  width: number;
  height: number;
}

/** The RGBA pixels of a window. */
export function colorize(input: ColorizeInput): Uint8ClampedArray<ArrayBuffer> {
  const { values, rgb, mask, style, lut, width, height } = input;
  const n = width * height;
  const out = new Uint8ClampedArray(n * 4);
  const nodata = style.nodata ?? input.nodata;
  if (style.mode === 'rgb' && rgb) {
    for (let i = 0; i < n; i++) {
      if (mask && mask[i] === 0) continue;
      // GDAL's rule for images: a pixel is nodata when all its bands are.
      if (nodata !== null && rgb[0][i] === nodata && rgb[1][i] === nodata && rgb[2][i] === nodata)
        continue;
      out[i * 4] = rgb[0][i] ?? 0;
      out[i * 4 + 1] = rgb[1][i] ?? 0;
      out[i * 4 + 2] = rgb[2][i] ?? 0;
      out[i * 4 + 3] = mask ? (mask[i] ?? 0) : 255;
    }
    return out;
  }
  const entries = lut.length / 4;
  if (entries === 0) return out;
  const log = style.log && style.min > 0;
  const lo = log ? Math.log10(style.min) : style.min;
  const span = (log ? Math.log10(style.max) : style.max) - lo;
  for (let i = 0; i < n; i++) {
    const v = values[i] ?? Number.NaN;
    if (!Number.isFinite(v) || v === nodata || (mask && mask[i] === 0)) continue;
    if (log && v <= 0) continue;
    const t = Math.min(1, Math.max(0, ((log ? Math.log10(v) : v) - lo) / span));
    const at = Math.round(t * (entries - 1)) * 4;
    out.set(lut.subarray(at, at + 4), i * 4);
  }
  return out;
}

export interface TileWindow {
  /** The box read, in Web Mercator metres, on whole tile pixels. */
  bbox: [number, number, number, number];
  /** Its place in the tile, in pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The part of a tile the file covers, on whole pixels of the tile: only it is
 * read (zoomed out, a tile is far larger than a small file). Null: none.
 */
export function tileWindow(
  tile: readonly [number, number, number, number],
  file: readonly [number, number, number, number],
  size: number,
): TileWindow | null {
  const [w, s, e, n] = tile;
  const res = (e - w) / size;
  const x0 = Math.max(0, Math.floor((Math.max(w, file[0]) - w) / res));
  const x1 = Math.min(size, Math.ceil((Math.min(e, file[2]) - w) / res));
  const y0 = Math.max(0, Math.floor((n - Math.min(n, file[3])) / res));
  const y1 = Math.min(size, Math.ceil((n - Math.max(s, file[1])) / res));
  if (x1 <= x0 || y1 <= y0) return null;
  return {
    bbox: [w + x0 * res, n - y1 * res, w + x1 * res, n - y0 * res],
    x: x0,
    y: y0,
    width: x1 - x0,
    height: y1 - y0,
  };
}
