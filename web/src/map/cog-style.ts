// SPDX-License-Identifier: GPL-3.0-or-later
// Hosted raster views (`vr`, docs/hosted.md, "Raster style"): the style of
// a COG, how a tile of it is named for the `cog://` protocol (cog-protocol.ts)
// and how a window of its values becomes pixels (in the worker,
// cog.worker.ts). Pure functions: no map, no DOM.

/** How a raster is drawn: one band through a ramp, three bands as an image, or relief. */
export type CogMode = 'continuous' | 'rgb' | 'hillshade';

export const COG_MODES: readonly CogMode[] = ['continuous', 'rgb', 'hillshade'];

/** Three bands as an image, over one stretch (bytes: 0–255, as they are). */
export interface RgbPart {
  /** Red, green, blue: 1-based bands. */
  bands: readonly [number, number, number];
  min: number;
  max: number;
}

/** The relief of the ramp's band (an elevation in metres). */
export interface HillshadePart {
  /** Of the sun, degrees clockwise from north. */
  azimuth: number;
  /** Of the sun above the horizon, degrees. */
  altitude: number;
  /** Vertical exaggeration. */
  z: number;
  /** Lit from four directions (225°, 270°, 315°, 360°), averaged. */
  multi: boolean;
  /** The ramp's colours, shaded; else grey relief. */
  blend: boolean;
}

export interface CogStyle {
  mode: CogMode;
  /** The band of the ramp and of the relief, 1-based. */
  band: number;
  min: number;
  max: number;
  /** A palette id of `@fxi/zartigl` (raster-palettes.ts). */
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
  rgb: RgbPart;
  hillshade: HillshadePart;
}

/** Bounds of the vertical exaggeration (as view_edit/raster_style.rs). */
export const Z_RANGE = [0.0001, 1_000_000] as const;

export const DEFAULT_COG_STYLE: CogStyle = {
  mode: 'continuous',
  band: 1,
  min: 0,
  max: 1,
  palette: 'viridis',
  reverse: false,
  log: false,
  opacity: 1,
  fade: null,
  nodata: null,
  rgb: { bands: [1, 2, 3], min: 0, max: 255 },
  hillshade: { azimuth: 315, altitude: 45, z: 1, multi: false, blend: false },
};

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const within = (v: unknown, low: number, high: number, fallback: number): number => {
  const n = num(v);
  return n !== null && n >= low && n <= high ? n : fallback;
};
const unit = (v: unknown, fallback: number): number => {
  const n = num(v);
  return n === null ? fallback : Math.min(1, Math.max(0, n));
};
const bandOf = (v: unknown, fallback: number): number => {
  const n = num(v);
  return n !== null && Number.isInteger(n) && n >= 1 && n <= 16 ? n : fallback;
};

function decodeRgb(v: unknown): RgbPart {
  const d = DEFAULT_COG_STYLE.rgb;
  if (!isObject(v) || !Array.isArray(v.bands) || v.bands.length !== 3) return d;
  const [r, g, b] = v.bands.map((x, i) => bandOf(x, d.bands[i] ?? 1));
  const min = num(v.min);
  const max = num(v.max);
  return {
    bands: [r ?? 1, g ?? 2, b ?? 3],
    ...(min !== null && max !== null && max > min ? { min, max } : { min: d.min, max: d.max }),
  };
}

function decodeHillshade(v: unknown): HillshadePart {
  const d = DEFAULT_COG_STYLE.hillshade;
  if (!isObject(v)) return d;
  return {
    azimuth: within(v.azimuth, 0, 360, d.azimuth),
    altitude: within(v.altitude, 0, 90, d.altitude),
    z: within(v.z, Z_RANGE[0], Z_RANGE[1], d.z),
    multi: v.multi === true,
    blend: v.blend === true,
  };
}

/**
 * The style of a stored `vr` document (`data.style`); defaults where missing
 * or broken. A style stored before the modes (`band`) reads as `continuous`.
 */
export function decodeCogStyle(data: Record<string, unknown>): CogStyle {
  const s = isObject(data.style) ? data.style : {};
  const d = DEFAULT_COG_STYLE;
  let min = num(s.min) ?? d.min;
  let max = num(s.max) ?? d.max;
  if (!(max > min)) [min, max] = [d.min, d.max];
  const fade = isObject(s.fade) ? { low: unit(s.fade.low, 0), high: unit(s.fade.high, 0) } : null;
  return {
    mode: s.mode === 'rgb' || s.mode === 'hillshade' ? s.mode : 'continuous',
    band: bandOf(s.band, d.band),
    min,
    max,
    palette: typeof s.palette === 'string' && s.palette ? s.palette : d.palette,
    reverse: s.reverse === true,
    log: s.log === true && min > 0,
    opacity: unit(s.opacity, 1),
    fade,
    nodata: num(s.nodata),
    rgb: decodeRgb(s.rgb),
    hillshade: decodeHillshade(s.hillshade),
  };
}

/** The style colours its band through the ramp (its legend is the ramp). */
export const drawsRamp = (s: CogStyle): boolean =>
  s.mode === 'continuous' || (s.mode === 'hillshade' && s.hillshade.blend);

/** The API body of the style (view_edit/raster_style.rs): every part, whatever the mode. */
export function encodeCogStyle(s: CogStyle): Record<string, unknown> {
  return { ...s };
}

const RAMP = ['band', 'min', 'max', 'palette', 'reverse', 'log', 'fade', 'nodata'] as const;

/** What the tiles of a style draw: its mode and the parts that mode reads (no opacity). */
function colouring(s: CogStyle): Record<string, unknown> {
  const pick = (keys: readonly (keyof CogStyle)[]) =>
    Object.fromEntries(keys.map((k) => [k, s[k]]));
  switch (s.mode) {
    case 'rgb':
      return { mode: s.mode, rgb: s.rgb, nodata: s.nodata };
    case 'hillshade':
      return s.hillshade.blend
        ? { mode: s.mode, ...pick(RAMP), hillshade: s.hillshade }
        : { mode: s.mode, ...pick(['band', 'nodata']), hillshade: s.hillshade };
    default:
      return { mode: s.mode, ...pick(RAMP) };
  }
}

/** Tile URL template of a COG file with a style: `cog://<file>/{z}/{x}/{y}?<colouring>`. */
export function cogTileUrl(file: string, s: CogStyle): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(colouring(s))) q.set(k, JSON.stringify(v));
  return `cog://${encodeURIComponent(file)}/{z}/{x}/{y}?${q.toString()}`;
}

export interface CogTile {
  file: string;
  z: number;
  x: number;
  y: number;
  style: CogStyle;
}

/** A tile URL of `cogTileUrl`, or null; parts not in it are the defaults. */
export function parseCogTile(url: string): CogTile | null {
  const m = /^cog:\/\/([^/]+)\/(\d+)\/(\d+)\/(\d+)\?(.*)$/.exec(url);
  if (!m) return null;
  const [, file, z, x, y, query] = m;
  const raw: Record<string, unknown> = {};
  for (const [k, v] of new URLSearchParams(query)) {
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

const RAD = Math.PI / 180;
const SUNS = [225, 270, 315, 360];

/**
 * The light (0–1) of each pixel of a `width` × `height` window, from
 * `values` read with a border of one pixel around it (`width + 2` columns,
 * rows from north to south), `cell` metres apart on the ground. Horn's
 * gradients; a missing neighbour counts as the centre; NaN where the centre
 * is missing.
 */
export function shade(
  values: Samples,
  width: number,
  height: number,
  cell: number,
  nodata: number | null,
  sun: Pick<HillshadePart, 'azimuth' | 'altitude' | 'z' | 'multi'>,
): Float32Array {
  const out = new Float32Array(width * height);
  const stride = width + 2;
  const alt = sun.altitude * RAD;
  const lights = (sun.multi ? SUNS : [sun.azimuth]).map((az) => [
    Math.sin(az * RAD) * Math.cos(alt),
    Math.cos(az * RAD) * Math.cos(alt),
  ]);
  const up = Math.sin(alt);
  const missing = (v: number) => !Number.isFinite(v) || v === nodata;
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const at = (row + 1) * stride + col + 1;
      const e = values[at] ?? Number.NaN;
      const i = row * width + col;
      if (missing(e)) {
        out[i] = Number.NaN;
        continue;
      }
      const v = (dr: number, dc: number) => {
        const x = values[at + dr * stride + dc] ?? Number.NaN;
        return missing(x) ? e : x;
      };
      const [a, b, c, d, f, g, h, k] = [
        v(-1, -1),
        v(-1, 0),
        v(-1, 1),
        v(0, -1),
        v(0, 1),
        v(1, -1),
        v(1, 0),
        v(1, 1),
      ];
      // Rising to the east, and to the south (rows go south), per metre.
      const east = (sun.z * (c + 2 * f + k - (a + 2 * d + g))) / (8 * cell);
      const south = (sun.z * (g + 2 * h + k - (a + 2 * b + c))) / (8 * cell);
      const norm = Math.sqrt(1 + east * east + south * south);
      let light = 0;
      for (const [sunEast = 0, sunNorth = 0] of lights)
        light += Math.max(0, (-east * sunEast + south * sunNorth + up) / norm);
      out[i] = light / lights.length;
    }
  }
  return out;
}

export interface ColorizeInput {
  /** The band drawn (continuous, hillshade: with a border of one pixel). */
  values: Samples;
  /** Red, green, blue (rgb mode). */
  rgb?: readonly [Samples, Samples, Samples];
  /** Alpha band of the file, as `values`: 0 is not drawn. */
  mask?: Samples;
  /** The file's nodata (the style's own wins). */
  nodata: number | null;
  style: CogStyle;
  /** RGBA entries over the domain (`rampBytes` of zartigl: reversed and faded already). */
  lut: Uint8Array;
  width: number;
  height: number;
  /** Ground metres per pixel (hillshade). */
  cell?: number;
}

/** The RGBA pixels of a window. */
export function colorize(input: ColorizeInput): Uint8ClampedArray<ArrayBuffer> {
  const { values, rgb, mask, style, lut, width, height } = input;
  const n = width * height;
  const out = new Uint8ClampedArray(n * 4);
  const nodata = style.nodata ?? input.nodata;
  if (style.mode === 'rgb' && rgb) {
    const { min, max } = style.rgb;
    const span = max - min;
    const byte = (v: number) => ((v - min) / span) * 255;
    for (let i = 0; i < n; i++) {
      if (mask && mask[i] === 0) continue;
      const [r = 0, g = 0, b = 0] = [rgb[0][i], rgb[1][i], rgb[2][i]];
      // GDAL's rule for images: a pixel is nodata when all its bands are.
      if (nodata !== null && r === nodata && g === nodata && b === nodata) continue;
      out[i * 4] = byte(r);
      out[i * 4 + 1] = byte(g);
      out[i * 4 + 2] = byte(b);
      out[i * 4 + 3] = mask ? (mask[i] ?? 0) : 255;
    }
    return out;
  }
  const relief = style.mode === 'hillshade';
  const light = relief
    ? shade(values, width, height, input.cell ?? 1, nodata, style.hillshade)
    : null;
  const ramp = !relief || style.hillshade.blend;
  const entries = lut.length / 4;
  if (ramp && entries === 0) return out;
  const log = style.log && style.min > 0;
  const lo = log ? Math.log10(style.min) : style.min;
  const span = (log ? Math.log10(style.max) : style.max) - lo;
  // A relief window has a border: its pixel `i` is at `at(i)` in the values.
  const at = relief
    ? (i: number) => (Math.floor(i / width) + 1) * (width + 2) + (i % width) + 1
    : (i: number) => i;
  for (let i = 0; i < n; i++) {
    const j = at(i);
    const v = values[j] ?? Number.NaN;
    if (!Number.isFinite(v) || v === nodata || (mask && mask[j] === 0)) continue;
    const s = light ? (light[i] ?? 0) : 1;
    if (!ramp) {
      const g = s * 255;
      out.set([g, g, g, 255], i * 4);
      continue;
    }
    if (log && v <= 0) continue;
    const t = Math.min(1, Math.max(0, ((log ? Math.log10(v) : v) - lo) / span));
    const k = Math.round(t * (entries - 1)) * 4;
    out[i * 4] = (lut[k] ?? 0) * s;
    out[i * 4 + 1] = (lut[k + 1] ?? 0) * s;
    out[i * 4 + 2] = (lut[k + 2] ?? 0) * s;
    out[i * 4 + 3] = lut[k + 3] ?? 0;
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

/** One image level of a COG pyramid (full resolution + overviews). */
export interface OverviewLevel {
  index: number;
  width: number;
  height: number;
  /** Metres per pixel along X. */
  resX: number;
  /** Metres per pixel along Y. */
  resY: number;
}

/**
 * Picks the coarsest COG overview whose resolution is at least as fine as
 * `targetRes` (with a small floating-point tolerance so an exact
 * GoogleMapsCompatible overview is chosen instead of skipped); falls back
 * to the finest level when overzooming past native resolution.
 */
export function pickOverview(
  levels: readonly OverviewLevel[],
  targetRes: number,
): OverviewLevel | null {
  const first = levels[0];
  if (!first) return null;
  let best: OverviewLevel | null = null;
  let finest = first;
  for (const level of levels) {
    if (level.resX < finest.resX) finest = level;
    if (level.resX <= targetRes * 1.001 && (!best || level.resX > best.resX)) best = level;
  }
  return best ?? finest;
}

/**
 * Pixel window `[x0, y0, x1, y1]` on an image of size `imgWidth × imgHeight`
 * covering `fileBbox` for a requested `bbox`. Always non-empty (`x1 > x0`,
 * `y1 > y0`) so overzoomed requests never collapse to 0×0.
 */
export function pixelWindow(
  bbox: readonly [number, number, number, number],
  fileBbox: readonly [number, number, number, number],
  imgWidth: number,
  imgHeight: number,
): [number, number, number, number] {
  const [w, s, e, n] = bbox;
  const [fw, fs, fe, fn] = fileBbox;
  const resX = (fe - fw) / imgWidth;
  const resY = (fn - fs) / imgHeight;
  const x0 = Math.floor((w - fw) / resX + 1e-3);
  const y0 = Math.floor((fn - n) / resY + 1e-3);
  const x1 = Math.max(x0 + 1, Math.ceil((e - fw) / resX - 1e-3));
  const y1 = Math.max(y0 + 1, Math.ceil((fn - s) / resY - 1e-3));
  return [x0, y0, x1, y1];
}
