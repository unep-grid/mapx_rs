// SPDX-License-Identifier: GPL-3.0-or-later
// The WMS helper of the raster editor (docs/views.md, "Editing a view";
// legacy `wms/index.js`): the GetCapabilities, GetMap and GetLegendGraphic
// URLs of a service, and its layers, read by the browser as legacy did
// (https, the service must allow CORS: the server never fetches them). The
// document is fetched and parsed in a worker (wms.worker.ts): only the
// light list of layers comes back to the page.
import type { WmsLayer } from './wms-parse';

export type { WmsLayer };

/** The service address without its query, and its own parameters but the WMS ones. */
function base(service: string): URL {
  const url = new URL(service.trim());
  for (const key of [...url.searchParams.keys()])
    if (
      ['service', 'request', 'version', 'layers', 'layer', 'bbox', 'width', 'height'].includes(
        key.toLowerCase(),
      )
    )
      url.searchParams.delete(key);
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
  const url = withParams(base(service), {
    bbox: 'BBOX_MAPLIBRE',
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
  });
  // URLSearchParams would escape the braces of the placeholder.
  return url.replace('BBOX_MAPLIBRE', '{bbox-epsg-3857}');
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
export function wmsLayers(service: string, signal: AbortSignal): Promise<LayersResult> {
  const worker = new Worker(new URL('./wms.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<LayersResult>((resolve) => {
    const end = (r: LayersResult) => {
      worker.terminate();
      resolve(r);
    };
    signal.addEventListener('abort', () => end({ ok: false, error: 'network' }), { once: true });
    worker.onmessage = (e: MessageEvent<LayersResult>) => end(e.data);
    worker.onerror = () => end({ ok: false, error: 'network' });
    worker.postMessage({ url: capabilitiesUrl(service) });
  });
}
