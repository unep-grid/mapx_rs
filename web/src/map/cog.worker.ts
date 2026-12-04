// SPDX-License-Identifier: GPL-3.0-or-later
// Tiles of hosted rasters (cog-protocol.ts), off the page: the COG is read
// in byte ranges through the API (`geotiff`, the session cookie goes with
// same-origin requests), the overview of the tile's resolution is picked,
// the band coloured by its palette (`rampBytes` of `@fxi/zartigl`) and the
// window encoded as a PNG. Open files and ramps are kept for the next tiles.
import { getPalettes, rampBytes } from '@fxi/zartigl/engine';
import { fromUrl, type GeoTIFF, type GeoTIFFImage } from 'geotiff';

import type { CogReply, CogRequest } from './cog-protocol';
import {
  type CogStyle,
  colorize,
  type OverviewLevel,
  parseCogTile,
  pickOverview,
  pixelWindow,
  tileBbox,
  type TileWindow,
  tileWindow,
} from './cog-style';

const SIZE = 256;
/** Of the Web Mercator sphere, metres. */
const EARTH_RADIUS = 6378137;
/** Open files kept (their headers and directories). */
const FILES = 8;
/** Decoded raw raster tiles kept (LRU) so style updates re-colour without re-reading the COG. */
const RAW_TILES = 128;

interface Opened {
  tiff: GeoTIFF;
  images: GeoTIFFImage[];
  levels: OverviewLevel[];
  bbox: [number, number, number, number];
  nodata: number | null;
  samples: number;
  /** 0-based sample of the alpha band, if any. */
  alpha: number | null;
}

interface RawTile {
  bands: ArrayLike<number>[];
  at: TileWindow;
  cell: number;
}

const files = new Map<string, Promise<Opened>>();
const ramps = new Map<string, Uint8Array>();
const rawTiles = new Map<string, RawTile>();
const scope = globalThis as unknown as {
  onmessage: ((e: MessageEvent<CogRequest>) => void) | null;
  postMessage(value: unknown, transfer?: Transferable[]): void;
};
const running = new Map<number, AbortController>();

function cacheRaw(key: string, entry: RawTile): void {
  rawTiles.delete(key);
  rawTiles.set(key, entry);
  for (const old of rawTiles.keys()) {
    if (rawTiles.size <= RAW_TILES) break;
    rawTiles.delete(old);
  }
}

async function open(url: string): Promise<Opened> {
  const tiff = await fromUrl(url, { allowFullFile: false });
  const count = await tiff.getImageCount();
  const images: GeoTIFFImage[] = [];
  for (let i = 0; i < count; i++) images.push(await tiff.getImage(i));
  const image = images[0];
  if (!image) throw new Error('empty geotiff');
  const bbox = image.getBoundingBox() as [number, number, number, number];
  const samples = image.getSamplesPerPixel();
  const levels: OverviewLevel[] = [];
  for (let index = 0; index < images.length; index++) {
    const img = images[index];
    if (!img) continue;
    if (index > 0) {
      // Skip internal transparency mask IFDs (NewSubfileType bit 2 / FILETYPE_MASK)
      // or IFDs with a different sample count than the primary image.
      const subfile = Number(img.fileDirectory.getValue('NewSubfileType') ?? 0);
      if ((subfile & 4) !== 0 || img.getSamplesPerPixel() !== samples) continue;
    }
    const width = img.getWidth();
    const height = img.getHeight();
    levels.push({
      index,
      width,
      height,
      resX: (bbox[2] - bbox[0]) / width,
      resY: (bbox[3] - bbox[1]) / height,
    });
  }
  const extra = image.fileDirectory.hasTag('ExtraSamples')
    ? await image.fileDirectory.loadValue('ExtraSamples')
    : undefined;
  const kinds: number[] =
    extra === undefined
      ? []
      : typeof extra === 'object'
        ? Array.from(extra as ArrayLike<number>, Number)
        : [Number(extra)];
  // GDAL adds an unassociated alpha as the last sample (ExtraSamples 2; 1: associated).
  const alpha = kinds.some((k) => k === 1 || k === 2) ? samples - 1 : null;
  return { tiff, images, levels, bbox, nodata: image.getGDALNoData(), samples, alpha };
}

function opened(url: string): Promise<Opened> {
  const known = files.get(url);
  if (known) {
    // Most recent last.
    files.delete(url);
    files.set(url, known);
    return known;
  }
  const p = open(url);
  p.catch(() => files.delete(url));
  files.set(url, p);
  for (const old of files.keys()) {
    if (files.size <= FILES) break;
    files.delete(old);
  }
  return p;
}

function rampOf(s: CogStyle): Uint8Array {
  const key = JSON.stringify([s.palette, s.reverse, s.fade]);
  const known = ramps.get(key);
  if (known) return known;
  const palette = getPalettes({ includeDeprecated: true }).find((p) => p.id === s.palette);
  const colors = palette?.colors ?? ['#000000', '#ffffff'];
  const ramp = rampBytes(colors, {
    size: 256,
    reverse: s.reverse,
    ...(s.fade ? { alphaFade: { low: s.fade.low, high: s.fade.high } } : {}),
  });
  ramps.set(key, ramp);
  return ramp;
}

/** The tile as a PNG: the window drawn at its place, the rest transparent. */
async function png(pixels: Uint8ClampedArray<ArrayBuffer>, at: TileWindow): Promise<ArrayBuffer> {
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2d context');
  ctx.putImageData(new ImageData(pixels, at.width, at.height), at.x, at.y);
  return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
}

async function tile(url: string, signal: AbortSignal): Promise<ArrayBuffer | null> {
  const t = parseCogTile(url);
  if (!t) throw new Error('cog tile url');
  const file = await opened(t.file);
  const style = t.style;
  const rgb = style.mode === 'rgb';
  const relief = style.mode === 'hillshade';
  const sample = (band: number) => Math.min(band, file.samples) - 1;
  const wanted = rgb ? style.rgb.bands.map(sample) : [sample(style.band)];
  if (file.alpha !== null) wanted.push(file.alpha);
  const smooth = file.nodata === null && style.nodata === null && file.alpha === null;
  const reliefMode = relief ? (smooth ? 2 : 1) : 0;
  const cacheKey = `${t.file}|${t.z}|${t.x}|${t.y}|${wanted.join(',')}|${reliefMode}`;
  let raw = rawTiles.get(cacheKey);
  if (raw) {
    // Touch LRU.
    rawTiles.delete(cacheKey);
    rawTiles.set(cacheKey, raw);
  } else {
    // Only the part of the tile the file covers is read (zoomed out, a tile is
    // far larger than the file); outside it, nothing to read.
    const at = tileWindow(tileBbox(t.z, t.x, t.y), file.bbox, SIZE);
    if (!at) return null;
    // Relief reads one more pixel around the window: the slopes of its edges.
    const res = (at.bbox[2] - at.bbox[0]) / at.width;
    const [w, s, e, n] = at.bbox;
    const readBbox: [number, number, number, number] = relief
      ? [w - res, s - res, e + res, n + res]
      : at.bbox;
    const readWidth = relief ? at.width + 2 : at.width;
    const readHeight = relief ? at.height + 2 : at.height;
    const fill = file.nodata ?? Number.NaN;
    const fillValue = wanted.map((_, i) =>
      file.alpha !== null && i === wanted.length - 1 ? 0 : fill,
    );
    const level = pickOverview(file.levels, res);
    const img = level ? file.images[level.index] : undefined;
    const wnd = level ? pixelWindow(readBbox, file.bbox, level.width, level.height) : null;
    // Use direct overview window reads when the window is bounded (exact 1:1 tiles,
    // interior overviews, and overzoom); fall back to bbox reads when zoomed far out
    // on a small raster so `geotiff` does not allocate a huge unclipped source window.
    const direct =
      wnd !== null &&
      img !== undefined &&
      wnd[2] - wnd[0] <= Math.max(readWidth * 4, 1024) &&
      wnd[3] - wnd[1] <= Math.max(readHeight * 4, 1024);
    let data: unknown;
    if (direct && wnd && img) {
      const exact = wnd[2] - wnd[0] === readWidth && wnd[3] - wnd[1] === readHeight;
      data = await img.readRasters({
        window: wnd,
        ...(exact
          ? {}
          : {
              width: readWidth,
              height: readHeight,
              resampleMethod: relief && smooth ? 'bilinear' : 'nearest',
            }),
        samples: wanted,
        interleave: false,
        fillValue,
        signal,
      });
    } else {
      data = await file.tiff.readRasters({
        bbox: readBbox,
        width: readWidth,
        height: readHeight,
        samples: wanted,
        interleave: false,
        resampleMethod: relief && smooth ? 'bilinear' : 'nearest',
        fillValue,
        signal,
      });
    }
    if (signal.aborted) return null;
    // Ground metres per pixel: Web Mercator stretches them by 1 / cos(latitude).
    const lat = 2 * Math.atan(Math.exp((s + n) / 2 / EARTH_RADIUS)) - Math.PI / 2;
    raw = {
      bands: data as unknown as ArrayLike<number>[],
      at,
      cell: res * Math.cos(lat),
    };
    cacheRaw(cacheKey, raw);
  }
  const mask = file.alpha !== null ? raw.bands[raw.bands.length - 1] : undefined;
  const [first = [], second = [], third = []] = raw.bands;
  const pixels = colorize({
    values: first,
    rgb: rgb ? [first, second, third] : undefined,
    mask,
    nodata: file.nodata,
    style,
    lut: rgb || (relief && !style.hillshade.blend) ? new Uint8Array(0) : rampOf(style),
    width: raw.at.width,
    height: raw.at.height,
    cell: raw.cell,
  });
  return png(pixels, raw.at);
}

scope.onmessage = async (e) => {
  const msg = e.data;
  if (msg.type === 'cancel') {
    running.get(msg.req)?.abort();
    running.delete(msg.req);
    return;
  }
  const abort = new AbortController();
  running.set(msg.req, abort);
  let reply: CogReply;
  try {
    reply = { type: 'tile', req: msg.req, data: await tile(msg.url, abort.signal) };
  } catch (err) {
    reply = { type: 'error', req: msg.req, message: String(err) };
  }
  running.delete(msg.req);
  if (abort.signal.aborted) return;
  if (reply.type === 'tile' && reply.data) scope.postMessage(reply, [reply.data]);
  else scope.postMessage(reply);
};
