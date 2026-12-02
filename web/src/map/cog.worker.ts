// SPDX-License-Identifier: GPL-3.0-or-later
// Tiles of hosted rasters (cog-protocol.ts), off the page: the COG is read
// in byte ranges through the API (`geotiff`, the session cookie goes with
// same-origin requests), the overview of the tile's resolution is picked,
// the band coloured by its palette (`rampBytes` of `@fxi/zartigl`) and the
// window encoded as a PNG. Open files and ramps are kept for the next tiles.
import { getPalettes, rampBytes } from '@fxi/zartigl/engine';
import { fromUrl, type GeoTIFF } from 'geotiff';

import type { CogReply, CogRequest } from './cog-protocol';
import {
  type CogStyle,
  colorize,
  parseCogTile,
  tileBbox,
  type TileWindow,
  tileWindow,
} from './cog-style';

const SIZE = 256;
/** Of the Web Mercator sphere, metres. */
const EARTH_RADIUS = 6378137;
/** Open files kept (their headers and directories). */
const FILES = 8;

interface Opened {
  tiff: GeoTIFF;
  bbox: number[];
  nodata: number | null;
  samples: number;
  /** 0-based sample of the alpha band, if any. */
  alpha: number | null;
}

const files = new Map<string, Promise<Opened>>();
const ramps = new Map<string, Uint8Array>();
const scope = globalThis as unknown as {
  onmessage: ((e: MessageEvent<CogRequest>) => void) | null;
  postMessage(value: unknown, transfer?: Transferable[]): void;
};
const running = new Map<number, AbortController>();

async function open(url: string): Promise<Opened> {
  const tiff = await fromUrl(url, { allowFullFile: false });
  const image = await tiff.getImage(0);
  const samples = image.getSamplesPerPixel();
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
  return { tiff, bbox: image.getBoundingBox(), nodata: image.getGDALNoData(), samples, alpha };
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
  // Only the part of the tile the file covers is read (zoomed out, a tile is
  // far larger than the file); outside it, nothing to read.
  const at = tileWindow(
    tileBbox(t.z, t.x, t.y),
    file.bbox as [number, number, number, number],
    SIZE,
  );
  if (!at) return null;
  const style = t.style;
  const rgb = style.mode === 'rgb';
  const relief = style.mode === 'hillshade';
  const sample = (band: number) => Math.min(band, file.samples) - 1;
  const wanted = rgb ? style.rgb.bands.map(sample) : [sample(style.band)];
  if (file.alpha !== null) wanted.push(file.alpha);
  // Relief reads one more pixel around the window: the slopes of its edges.
  const res = (at.bbox[2] - at.bbox[0]) / at.width;
  const [w, s, e, n] = at.bbox;
  const read = relief
    ? { bbox: [w - res, s - res, e + res, n + res], width: at.width + 2, height: at.height + 2 }
    : { bbox: at.bbox, width: at.width, height: at.height };
  const fill = file.nodata ?? Number.NaN;
  const smooth = file.nodata === null && style.nodata === null && file.alpha === null;
  const data = await file.tiff.readRasters({
    ...read,
    samples: wanted,
    interleave: false,
    // Relief from nearest samples shows the pixels as steps when zoomed in;
    // bilinear would blend a nodata value into the elevations (false cliffs).
    resampleMethod: relief && smooth ? 'bilinear' : 'nearest',
    // Outside the file within the window (its edge pixels): not drawn.
    fillValue: wanted.map((_, i) => (file.alpha !== null && i === wanted.length - 1 ? 0 : fill)),
    signal,
  });
  const bands = data as unknown as ArrayLike<number>[];
  const mask = file.alpha !== null ? bands[bands.length - 1] : undefined;
  const [first = [], second = [], third = []] = bands;
  // Ground metres per pixel: Web Mercator stretches them by 1 / cos(latitude).
  const lat = 2 * Math.atan(Math.exp((s + n) / 2 / EARTH_RADIUS)) - Math.PI / 2;
  const pixels = colorize({
    values: first,
    rgb: rgb ? [first, second, third] : undefined,
    mask,
    nodata: file.nodata,
    style,
    lut: rgb || (relief && !style.hillshade.blend) ? new Uint8Array(0) : rampOf(style),
    width: at.width,
    height: at.height,
    cell: res * Math.cos(lat),
  });
  return png(pixels, at);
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
