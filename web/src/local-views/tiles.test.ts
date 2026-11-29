// SPDX-License-Identifier: GPL-3.0-or-later
// @vitest-environment node
import { VectorTile } from '@mapbox/vector-tile';
import { GeoJSONVT } from '@maplibre/geojson-vt';
import { fromGeojsonVt } from '@maplibre/vt-pbf';
import { PbfReader } from 'pbf';
import { describe, expect, it, vi } from 'vitest';

import {
  handleTileMessage,
  LOCAL_TILE_LAYER,
  type TileReply,
  type TileRequest,
  type TileState,
} from './tile-index';
import { createLocalTiles, localTileUrl } from './tiles';

const LAKES = new Blob([
  JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'Leman', depth: 310 },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [6.1, 46.2],
              [6.9, 46.2],
              [6.9, 46.5],
              [6.1, 46.5],
              [6.1, 46.2],
            ],
          ],
        },
      },
      {
        type: 'Feature',
        properties: { name: 'Spot' },
        geometry: { type: 'Point', coordinates: [6.5, 46.3] },
      },
    ],
  }),
]);

const libs = { GeoJSONVT, fromGeojsonVt } as never;

/** The worker, run in this thread: messages in, replies out (with what they transfer). */
function inThread() {
  const state: TileState = { indexes: new Map(), canceled: new Set() };
  const indexes = state.indexes;
  const sent: TileRequest[] = [];
  const transfers: Transferable[][] = [];
  const w = {
    onmessage: null as ((e: MessageEvent<TileReply>) => void) | null,
    onerror: null as ((e: ErrorEvent) => void) | null,
    terminate: vi.fn(),
    postMessage(msg: TileRequest) {
      sent.push(msg);
      void handleTileMessage(
        state,
        msg,
        (r, transfer) => {
          transfers.push(transfer ?? []);
          w.onmessage?.({ data: r } as MessageEvent<TileReply>);
        },
        libs,
      );
    },
  };
  return { w, sent, indexes, transfers };
}

const params = (id: string, z: number, x: number, y: number) =>
  ({
    url: localTileUrl(id)
      .replace('{z}', String(z))
      .replace('{x}', String(x))
      .replace('{y}', String(y)),
  }) as never;
const abort = () => new AbortController();

describe('local view tiles', () => {
  it('cut a view into vector tiles in the worker: its features and properties, one layer, the buffer handed over', async () => {
    const t = inThread();
    const data = vi.fn(async () => LAKES);
    const tiles = createLocalTiles(data, () => t.w);
    const { data: buffer } = (await tiles.protocol(params('MX-GJ-A', 0, 0, 0), abort())) as {
      data: ArrayBuffer;
    };
    const tile = new VectorTile(new PbfReader(new Uint8Array(buffer)));
    const layer = tile.layers[LOCAL_TILE_LAYER];
    expect(layer?.length).toBe(2);
    expect(layer?.feature(0).properties).toEqual({ name: 'Leman', depth: 310 });
    expect(t.transfers.at(-1)?.[0]).toBe(buffer);
    // Another tile of the same view: read and indexed once.
    await tiles.protocol(params('MX-GJ-A', 1, 1, 0), abort());
    expect(data).toHaveBeenCalledTimes(1);
    expect(t.sent.filter((m) => m.type === 'load')).toHaveLength(1);
    // Off the map: the index is freed; shown again, built again.
    tiles.drop('MX-GJ-A');
    expect(t.indexes.has('MX-GJ-A')).toBe(false);
    await tiles.protocol(params('MX-GJ-A', 0, 0, 0), abort());
    expect(data).toHaveBeenCalledTimes(2);
  });

  it('give empty tiles for a view gone or unreadable, and try it again later', async () => {
    const t = inThread();
    let blob: Blob | null = null;
    const tiles = createLocalTiles(
      async () => blob,
      () => t.w,
    );
    expect(
      ((await tiles.protocol(params('MX-GJ-B', 0, 0, 0), abort())) as { data: ArrayBuffer }).data
        .byteLength,
    ).toBe(0);
    blob = new Blob(['not json']);
    expect(
      ((await tiles.protocol(params('MX-GJ-B', 0, 0, 0), abort())) as { data: ArrayBuffer }).data
        .byteLength,
    ).toBe(0);
    blob = LAKES;
    expect(
      ((await tiles.protocol(params('MX-GJ-B', 0, 0, 0), abort())) as { data: ArrayBuffer }).data
        .byteLength,
    ).toBeGreaterThan(0);
    // A tile outside the data: empty, not an error.
    expect(
      ((await tiles.protocol(params('MX-GJ-B', 5, 0, 0), abort())) as { data: ArrayBuffer }).data
        .byteLength,
    ).toBe(0);
  });
});

describe('local view tiles, failures', () => {
  it('end what waits on a worker that fails, and start another for the next tile', async () => {
    const t = inThread();
    const silent = { ...t.w, postMessage: vi.fn() };
    let spawned = 0;
    const tiles = createLocalTiles(
      async () => LAKES,
      () => (spawned++ === 0 ? silent : t.w),
    );
    const first = tiles.protocol(params('MX-GJ-C', 0, 0, 0), abort());
    await vi.waitFor(() => expect(silent.postMessage).toHaveBeenCalled());
    silent.onerror?.(new Event('error') as ErrorEvent);
    expect(((await first) as { data: ArrayBuffer }).data.byteLength).toBe(0);
    expect(silent.terminate).toHaveBeenCalled();
    expect(
      ((await tiles.protocol(params('MX-GJ-C', 0, 0, 0), abort())) as { data: ArrayBuffer }).data
        .byteLength,
    ).toBeGreaterThan(0);
    expect(spawned).toBe(2);
  });

  it('match each reply to its request: an old load does not settle a new one; a canceled tile is not made', async () => {
    const t = inThread();
    const held: TileRequest[] = [];
    // Loads held back until released: a view hidden and shown again meanwhile.
    const w = {
      ...t.w,
      postMessage: (m: TileRequest) => (m.type === 'load' ? held.push(m) : t.w.postMessage(m)),
    };
    const tiles = createLocalTiles(
      async () => LAKES,
      () => w,
    );
    t.w.onmessage = (e) => w.onmessage?.(e);
    const first = tiles.protocol(params('MX-GJ-D', 0, 0, 0), abort());
    await vi.waitFor(() => expect(held).toHaveLength(1));
    tiles.drop('MX-GJ-D');
    const second = tiles.protocol(params('MX-GJ-D', 0, 0, 0), abort());
    await vi.waitFor(() => expect(held).toHaveLength(2));
    const [old, fresh] = held as [TileRequest & { req: number }, TileRequest & { req: number }];
    // The old load answers first, unreadable: the new one still waits for its own.
    w.onmessage?.({ data: { type: 'loaded', req: old.req, ok: false } } as MessageEvent<TileReply>);
    t.w.postMessage(fresh);
    expect(((await first) as { data: ArrayBuffer }).data.byteLength).toBe(0);
    expect(((await second) as { data: ArrayBuffer }).data.byteLength).toBeGreaterThan(0);
    // Panned away before it is made: rejected as aborted, nothing sent back.
    const stop = abort();
    const replies = t.transfers.length;
    const canceled = tiles.protocol(params('MX-GJ-D', 1, 1, 0), stop);
    stop.abort();
    await expect(canceled).rejects.toMatchObject({ name: 'AbortError' });
    expect(t.transfers.length).toBe(replies);
  });
});
