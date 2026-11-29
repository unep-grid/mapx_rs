// SPDX-License-Identifier: GPL-3.0-or-later
// The WMS helper of the raster editor (docs/views.md, "Editing a view";
// legacy `wms/index.js`): the GetCapabilities, GetMap and GetLegendGraphic
// URLs of a service, and its layers, read by the browser as legacy did
// (https, the service must allow CORS: the server never fetches them). The
// document is fetched and parsed in a worker (wms.worker.ts): only the
// light list of layers comes back to the page.
import type { WmsLayer } from './wms-parse';

export type { WmsLayer };

/** Parameters of WMS requests, replaced whatever their case (a pasted GetMap URL). */
const WMS_KEYS = new Set([
  'service',
  'request',
  'version',
  'layers',
  'layer',
  'bbox',
  'width',
  'height',
  'srs',
  'crs',
  'format',
  'styles',
  'style',
  'transparent',
  'exceptions',
  'zindex',
]);

/** The service address without its query, and its own parameters but the WMS ones. */
function base(service: string): URL {
  const url = new URL(service.trim());
  for (const key of [...url.searchParams.keys()])
    if (WMS_KEYS.has(key.toLowerCase())) url.searchParams.delete(key);
  return url;
}

const withParams = (url: URL, params: Record<string, string>): string => {
  const out = new URL(url);
  for (const [k, v] of Object.entries(params)) out.searchParams.set(k, v);
  return out.toString();
};

/** A WMS endpoint the browser may ask: https (legacy; http needs the mirror, later). */
export function serviceOk(service: string): boolean {
  try {
    const url = new URL(service.trim());
    return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function capabilitiesUrl(service: string): string {
  return withParams(base(service), {
    service: 'WMS',
    request: 'GetCapabilities',
    version: '1.1.1',
  });
}

/** Legacy `urlTile`: GetMap in Web Mercator, the box filled in by MapLibre. */
export function tileUrl(service: string, layer: string, size: 256 | 512): string {
  const url = new URL(
    withParams(base(service), {
      service: 'WMS',
      version: '1.1.1',
      styles: '',
      request: 'GetMap',
      srs: 'EPSG:3857',
      layers: layer,
      format: 'image/png',
      transparent: 'true',
      height: String(size),
      width: String(size),
    }),
  );
  // Appended as written: URLSearchParams would escape the braces of the placeholder.
  const hash = url.hash;
  url.hash = '';
  return `${url.toString()}&bbox={bbox-epsg-3857}${hash}`;
}

/** Legacy `urlLegend`: GetLegendGraphic as a PNG. */
export function legendUrl(service: string, layer: string): string {
  return withParams(base(service), {
    service: 'WMS',
    version: '1.1.1',
    request: 'GetLegendGraphic',
    layer,
    format: 'image/png',
  });
}

export type LayersResult =
  | { ok: true; layers: WmsLayer[] }
  | { ok: false; error: 'network' | 'too_large' | 'not_wms' | 'timeout' };

/** The layers of a service, read in a worker; aborted with `signal`. */
/** The page's own deadline: a worker stuck parsing cannot stop its own timer. */
const DEADLINE_MS = 25_000;

export function wmsLayers(service: string, signal: AbortSignal): Promise<LayersResult> {
  if (signal.aborted) return Promise.resolve({ ok: false, error: 'network' });
  const worker = new Worker(new URL('./wms.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<LayersResult>((resolve) => {
    const onAbort = () => end({ ok: false, error: 'network' });
    const deadline = setTimeout(() => end({ ok: false, error: 'timeout' }), DEADLINE_MS);
    const end = (r: LayersResult) => {
      clearTimeout(deadline);
      signal.removeEventListener('abort', onAbort);
      worker.terminate();
      resolve(r);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    worker.onmessage = (e: MessageEvent<LayersResult>) => end(e.data);
    worker.onerror = () => end({ ok: false, error: 'network' });
    worker.postMessage({ url: capabilitiesUrl(service) });
  });
}
