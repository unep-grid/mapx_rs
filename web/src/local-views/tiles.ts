// SPDX-License-Identifier: GPL-3.0-or-later
// Local views on the map as vector tiles made in a worker
// (tiles.worker.ts): `mxlocal://<id>/{z}/{x}/{y}`. A GeoJSON source would
// not do: MapLibre fetches a non-http URL on the main thread and sends the
// parsed features back to it, so a large file would block the page. Here
// the page only hands the view's Blob to the worker (a handle, not a copy)
// and passes tile buffers on, transferred. An index is built when its view
// is first drawn, and dropped when it leaves the map.
import type { AddProtocolAction } from 'maplibre-gl';

import type { TileReply, TileRequest } from './tile-index';

export { LOCAL_TILE_LAYER, LOCAL_TILE_MAXZOOM } from './tile-index';

export const LOCAL_PROTOCOL = 'mxlocal';

/** Tile URL of a local view's source. */
export const localTileUrl = (id: string): string =>
  `${LOCAL_PROTOCOL}://${encodeURIComponent(id)}/{z}/{x}/{y}`;

export interface TileWorker {
  postMessage(msg: TileRequest): void;
  onmessage: ((e: MessageEvent<TileReply>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  terminate(): void;
}

export interface LocalTiles {
  /** The MapLibre protocol (`addProtocol(LOCAL_PROTOCOL, tiles.protocol)`). */
  protocol: AddProtocolAction;
  /** Frees a view's index (it left the map, or was removed). */
  drop(id: string): void;
}

const aborted = () => new DOMException('aborted', 'AbortError');

export function createLocalTiles(
  dataOf: (id: string) => Promise<Blob | null>,
  spawn: () => TileWorker = () =>
    new Worker(new URL('./tiles.worker.ts', import.meta.url), { type: 'module' }),
): LocalTiles {
  let worker: TileWorker | null = null;
  let req = 0;
  /** Requests sent to the worker, by number: a tile's buffer or a load's result. */
  const pending = new Map<number, (r: TileReply | null) => void>();
  /** Views loaded (or loading) in the worker: true once indexed, false when unreadable. */
  const loads = new Map<string, Promise<boolean>>();
  const settle = (n: number, r: TileReply | null) => {
    pending.get(n)?.(r);
    pending.delete(n);
  };
  /** The worker failed: what waits on it ends (empty), the next request starts another. */
  const fail = () => {
    worker?.terminate();
    worker = null;
    loads.clear();
    for (const n of [...pending.keys()]) settle(n, null);
  };
  const get = (): TileWorker => {
    if (worker) return worker;
    const w = spawn();
    w.onmessage = (e) => settle(e.data.req, e.data);
    w.onerror = fail;
    worker = w;
    return w;
  };
  const ask = (
    msg: (n: number) => TileRequest,
  ): { n: number; reply: Promise<TileReply | null> } => {
    req += 1;
    const n = req;
    const reply = new Promise<TileReply | null>((resolve) => pending.set(n, resolve));
    get().postMessage(msg(n));
    return { n, reply };
  };
  const load = (id: string): Promise<boolean> => {
    const known = loads.get(id);
    if (known) return known;
    const p: Promise<boolean> = dataOf(id).then(async (blob) => {
      if (loads.get(id) !== p) return false;
      if (!blob) {
        // Gone (or not readable now): asked again next time.
        loads.delete(id);
        return false;
      }
      const r = await ask((n) => ({ type: 'load', req: n, id, blob })).reply;
      const ok = r?.type === 'loaded' && r.ok;
      if (!ok && loads.get(id) === p) loads.delete(id);
      return ok;
    });
    loads.set(id, p);
    return p;
  };
  return {
    async protocol(params, abort) {
      const m = /^mxlocal:\/\/([^/]+)\/(\d+)\/(\d+)\/(\d+)$/.exec(params.url);
      if (!m) throw new Error('local tile url');
      const id = decodeURIComponent(m[1] ?? '');
      const [z, x, y] = [Number(m[2]), Number(m[3]), Number(m[4])];
      // Hidden while it is indexed: rejected at once, the index goes on for the next request.
      const stopped = new Promise<never>((_, reject) => {
        if (abort.signal.aborted) reject(aborted());
        abort.signal.addEventListener('abort', () => reject(aborted()), { once: true });
      });
      stopped.catch(() => {});
      const ok = await Promise.race([load(id), stopped]);
      if (abort.signal.aborted) throw aborted();
      // Gone or unreadable: empty tiles (a new buffer each: MapLibre takes it), not errors on every tile.
      if (!ok) return { data: new ArrayBuffer(0) };
      const { n, reply } = ask((k) => ({ type: 'tile', req: k, id, z, x, y }));
      // Panned away: not made, not waited for.
      const onAbort = () => {
        worker?.postMessage({ type: 'cancel', req: n });
        settle(n, null);
      };
      abort.signal.addEventListener('abort', onAbort, { once: true });
      const r = await reply;
      abort.signal.removeEventListener('abort', onAbort);
      if (abort.signal.aborted) throw aborted();
      return { data: r?.type === 'tile' && r.data ? r.data : new ArrayBuffer(0) };
    },
    drop(id) {
      if (!loads.has(id)) return;
      loads.delete(id);
      worker?.postMessage({ type: 'drop', id });
    },
  };
}
