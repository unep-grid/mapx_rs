// SPDX-License-Identifier: GPL-3.0-or-later
// `cog://` for MapLibre (hosted raster views, docs/hosted.md): a tile of a
// COG coloured by its style (cog-style.ts), made in a worker
// (cog.worker.ts): the worker reads the file in byte ranges through the
// API, picks the overview, colours the values and encodes a PNG. The page
// only passes URLs and buffers (transferred). Tiles are spread over a few
// workers; one panned away is cancelled.
import type { AddProtocolAction } from 'maplibre-gl';

export const COG_PROTOCOL = 'cog';

/** Asks a worker for a tile, or cancels it. */
export type CogRequest =
  { type: 'tile'; req: number; url: string } | { type: 'cancel'; req: number };

/** A tile (PNG bytes; null: nothing there), or why not. */
export type CogReply =
  | { type: 'tile'; req: number; data: ArrayBuffer | null }
  | { type: 'error'; req: number; message: string };

export interface CogWorker {
  postMessage(msg: CogRequest): void;
  onmessage: ((e: MessageEvent<CogReply>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  terminate(): void;
}

/** A transparent 1 × 1 PNG: a tile with nothing to draw (MapLibre decodes every answer). */
export const EMPTY_PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNgYGBgAAAABQABeqhXUAAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);

const aborted = () => new DOMException('aborted', 'AbortError');

/** Workers at most: tiles decode in parallel, the page keeps its cores. */
const POOL = 2;

/**
 * Sticky worker slot for a `cog://` URL: hashed on the tile address before `?`
 * (`cog://<file>/<z>/<x>/<y>`), so re-colouring the same tile hits the same
 * worker and its decoded raw-tile cache.
 */
export function tileWorkerSlot(url: string, size: number): number {
  if (size <= 1) return 0;
  const q = url.indexOf('?');
  const key = q >= 0 ? url.slice(0, q) : url;
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % size;
}

export function createCogTiles(
  spawn: () => CogWorker = () =>
    new Worker(new URL('./cog.worker.ts', import.meta.url), { type: 'module' }),
  size = POOL,
): AddProtocolAction {
  const workers: (CogWorker | null)[] = Array.from({ length: size }, () => null);
  let req = 0;
  const pending = new Map<number, { at: number; settle: (r: CogReply | null) => void }>();
  const settle = (n: number, r: CogReply | null) => {
    pending.get(n)?.settle(r);
    pending.delete(n);
  };
  /** A worker failed: what waits on it ends (empty), the next request starts another. */
  const fail = (at: number) => {
    workers[at]?.terminate();
    workers[at] = null;
    for (const [n, p] of [...pending]) if (p.at === at) settle(n, null);
  };
  const get = (at: number): CogWorker => {
    const known = workers[at];
    if (known) return known;
    const w = spawn();
    w.onmessage = (e) => settle(e.data.req, e.data);
    w.onerror = () => fail(at);
    workers[at] = w;
    return w;
  };
  return async (params, abort) => {
    if (abort.signal.aborted) throw aborted();
    req += 1;
    const n = req;
    const at = tileWorkerSlot(params.url, size);
    const reply = new Promise<CogReply | null>((resolve) =>
      pending.set(n, { at, settle: resolve }),
    );
    get(at).postMessage({ type: 'tile', req: n, url: params.url });
    const onAbort = () => {
      workers[at]?.postMessage({ type: 'cancel', req: n });
      settle(n, null);
    };
    abort.signal.addEventListener('abort', onAbort, { once: true });
    const r = await reply;
    abort.signal.removeEventListener('abort', onAbort);
    if (abort.signal.aborted) throw aborted();
    if (r?.type === 'error') throw new Error(r.message);
    // A new buffer each time: MapLibre takes it.
    return { data: r?.type === 'tile' && r.data ? r.data : EMPTY_PNG.slice().buffer };
  };
}
