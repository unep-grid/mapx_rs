// SPDX-License-Identifier: GPL-3.0-or-later
import { inflateSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import {
  type CogReply,
  type CogRequest,
  type CogWorker,
  createCogTiles,
  EMPTY_PNG,
  tileWorkerSlot,
} from './cog-protocol';

class FakeWorker implements CogWorker {
  sent: CogRequest[] = [];
  onmessage: ((e: MessageEvent<CogReply>) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  terminated = false;
  postMessage(msg: CogRequest) {
    this.sent.push(msg);
  }
  reply(r: CogReply) {
    this.onmessage?.({ data: r } as MessageEvent<CogReply>);
  }
  terminate() {
    this.terminated = true;
  }
}

const params = (url: string) => ({ url, type: 'arrayBuffer' as const });

function must<T>(v: T | undefined): T {
  if (v === undefined) throw new Error('missing');
  return v;
}

describe('cog:// tiles', () => {
  it('asks a worker for each tile and passes its PNG on', async () => {
    const workers: FakeWorker[] = [];
    const tiles = createCogTiles(() => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    }, 1);
    const tile = tiles(params('cog://f/1/0/0?mode="band"'), new AbortController());
    const w = must(workers[0]);
    expect(w.sent).toEqual([{ type: 'tile', req: 1, url: 'cog://f/1/0/0?mode="band"' }]);
    const png = new Uint8Array([1, 2, 3]).buffer;
    w.reply({ type: 'tile', req: 1, data: png });
    expect((await tile).data).toBe(png);
  });

  it('answers a clear tile where there is nothing, an error where it failed', async () => {
    const w = new FakeWorker();
    const tiles = createCogTiles(() => w, 1);
    const empty = tiles(params('cog://f/0/0/0?'), new AbortController());
    w.reply({ type: 'tile', req: 1, data: null });
    const data = (await empty).data as ArrayBuffer;
    // A PNG (MapLibre decodes it).
    expect(Array.from(new Uint8Array(data).slice(1, 4))).toEqual([80, 78, 71]);
    const failed = tiles(params('cog://f/0/0/0?'), new AbortController());
    w.reply({ type: 'error', req: 2, message: '404' });
    await expect(failed).rejects.toThrow('404');
  });

  it('cancels a tile panned away', async () => {
    const w = new FakeWorker();
    const tiles = createCogTiles(() => w, 1);
    const abort = new AbortController();
    const tile = tiles(params('cog://f/0/0/0?'), abort);
    abort.abort();
    await expect(tile).rejects.toThrow('aborted');
    expect(w.sent.at(-1)).toEqual({ type: 'cancel', req: 1 });
  });

  it('spreads tiles over its workers and replaces one that failed', async () => {
    const workers: FakeWorker[] = [];
    const tiles = createCogTiles(() => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    }, 2);
    const a = tiles(params('cog://f/0/0/0?'), new AbortController());
    // Find a tile address that hashes to the other worker slot.
    const other =
      tileWorkerSlot('cog://f/0/0/1?', 2) !== tileWorkerSlot('cog://f/0/0/0?', 2)
        ? 'cog://f/0/0/1?'
        : 'cog://f/0/0/2?';
    void tiles(params(other), new AbortController());
    expect(workers).toHaveLength(2);
    // The worker of the first tile fails: the tile ends clear, another worker comes next.
    const first = must(workers.find((w) => w.sent.some((m) => m.req === 1)));
    first.onerror?.({} as ErrorEvent);
    expect(first.terminated).toBe(true);
    expect(((await a).data as ArrayBuffer).byteLength).toBeGreaterThan(0);
    void tiles(params('cog://f/0/0/0?'), new AbortController());
    expect(workers).toHaveLength(3);
  });

  it('routes the same tile address to the same worker across style updates', () => {
    const workers: FakeWorker[] = [];
    const tiles = createCogTiles(() => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    }, 4);
    void tiles(params('cog://f/5/12/14?palette="viridis"'), new AbortController());
    void tiles(params('cog://f/5/12/14?palette="magma"'), new AbortController());
    expect(workers).toHaveLength(1);
    expect(workers[0]?.sent).toHaveLength(2);
  });
});

describe('the empty tile', () => {
  it('is one fully transparent pixel', () => {
    // The IDAT chunk of the PNG, inflated: a filter byte, then RGBA.
    const bytes = Buffer.from(EMPTY_PNG);
    const at = bytes.indexOf('IDAT');
    const length = bytes.readUInt32BE(at - 4);
    const pixel = inflateSync(bytes.subarray(at + 4, at + 4 + length));
    expect([...pixel]).toEqual([0, 0, 0, 0, 0]);
  });
});
