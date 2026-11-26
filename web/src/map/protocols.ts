// SPDX-License-Identifier: GPL-3.0-or-later
// Request handlers MapLibre uses for the basemap (docs/map.md):
//   pmtiles://<archive URL>[/z/x/y]   tiles read from the archive with range requests
//   mapx-glyphs://<fontstack>/<range> glyph PBFs from the configured template
// Both tolerate a missing basemap (development without `npm run
// basemap:fetch`, a store outage): the map then draws its background and
// skips labels, without errors.

/** The parts of MapLibre's request parameters the handlers read. */
export interface ProtocolRequest {
  url: string;
  type?: 'string' | 'json' | 'arrayBuffer' | 'image';
}

export interface ProtocolResponse<T> {
  data: T;
}

export type BasemapStatus = 'ready' | 'missing';

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const GLYPH_URL = /^mapx-glyphs:\/\/([^/]+)\/(\d+-\d+)$/;

/** Handler for `mapx-glyphs://`: an absent range answers empty, so labels are skipped. */
export function glyphLoader(template: string, fetchFn: Fetch) {
  return async (req: ProtocolRequest, abort: AbortController): Promise<ProtocolResponse<ArrayBuffer>> => {
    const m = GLYPH_URL.exec(req.url);
    if (!m) throw new Error(`unexpected glyph URL ${req.url}`);
    // The font stack arrives URL-encoded; keep it so.
    const url = template.replace('{fontstack}', m[1] ?? '').replace('{range}', m[2] ?? '');
    try {
      const res = await fetchFn(url, { signal: abort.signal });
      const type = res.headers.get('content-type') ?? '';
      // A dev server or SPA host answers unknown paths with index.html.
      if (!res.ok || type.includes('text/html')) return { data: new ArrayBuffer(0) };
      return { data: await res.arrayBuffer() };
    } catch (err) {
      if (abort.signal.aborted) throw err;
      return { data: new ArrayBuffer(0) };
    }
  };
}

/** The `pmtiles` package's handler: TileJSON objects and tile bytes. */
type Inner = (req: ProtocolRequest, abort: AbortController) => Promise<ProtocolResponse<unknown>>;

/**
 * Wraps the `pmtiles` protocol: when the archive cannot be read, the source
 * becomes a single empty zoom-0 tile instead of a stream of errors.
 */
export function tolerantPmtiles(inner: Inner, onStatus: (status: BasemapStatus) => void) {
  return async (req: ProtocolRequest, abort: AbortController): Promise<ProtocolResponse<object>> => {
    try {
      const res = await inner(req, abort);
      if (req.type === 'json') onStatus('ready');
      return { ...res, data: res.data as object };
    } catch (err) {
      if (abort.signal.aborted) throw err;
      onStatus('missing');
      if (req.type === 'json') {
        return { data: { tilejson: '3.0.0', tiles: [`${req.url}/{z}/{x}/{y}`], minzoom: 0, maxzoom: 0 } };
      }
      return { data: new Uint8Array(0) };
    }
  };
}
