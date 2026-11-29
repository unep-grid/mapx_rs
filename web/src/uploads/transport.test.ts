// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';

import { CHUNK_BYTES, type ChunkSender, sendFile, SendFailure } from './transport';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

function server(size: number) {
  let received = 0;
  const offsets: number[] = [];
  const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'POST')
      return json(201, { id: 'u1', offset: 0, size, state: 'receiving' });
    if (init?.method === 'DELETE') return new Response(null, { status: 204 });
    return json(200, { id: 'u1', offset: received, size, state: 'receiving' });
  });
  const ok: ChunkSender = async (_url, offset, chunk, onProgress) => {
    offsets.push(offset);
    if (offset !== received)
      return { status: 409, body: { error: 'offset_mismatch', upload: { offset: received } } };
    onProgress(chunk.size);
    received += chunk.size;
    return {
      status: 200,
      body: { id: 'u1', offset: received, size, state: received === size ? 'queued' : 'receiving' },
    };
  };
  return { fetchFn, ok, offsets, received: () => received };
}

const noSleep = () => Promise.resolve();
const file = (bytes: number) => new Blob([new Uint8Array(bytes)]);

describe('sendFile', () => {
  it('sends a large file in chunks, with its progress', async () => {
    const size = 2 * CHUNK_BYTES + 123;
    const s = server(size);
    const progress: number[] = [];
    const created = vi.fn();
    const r = await sendFile(
      'P',
      file(size),
      'big.gpkg',
      { title: 'Big' },
      {
        onCreated: created,
        onProgress: (n) => progress.push(n),
        signal: new AbortController().signal,
      },
      { fetchFn: s.fetchFn as never, sendChunk: s.ok, sleep: noSleep },
    );
    expect(r.offset).toBe(size);
    expect(s.offsets).toEqual([0, CHUNK_BYTES, 2 * CHUNK_BYTES]);
    expect(created).toHaveBeenCalledWith('u1');
    expect(progress.at(-1)).toBe(size);
    const post = s.fetchFn.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(post.body as string)).toEqual({ filename: 'big.gpkg', size, title: 'Big' });
  });

  it('tries a broken chunk again from the offset the server has (resume, not restart)', async () => {
    const size = 2 * CHUNK_BYTES;
    const s = server(size);
    let broken = 1;
    const flaky: ChunkSender = async (url, offset, chunk, onProgress, signal) => {
      if (offset === CHUNK_BYTES && broken-- > 0) throw new SendFailure({ kind: 'network' });
      return s.ok(url, offset, chunk, onProgress, signal);
    };
    const sleeps: number[] = [];
    await sendFile(
      'P',
      file(size),
      'a.gpkg',
      {},
      { signal: new AbortController().signal },
      { fetchFn: s.fetchFn as never, sendChunk: flaky, sleep: async (ms) => void sleeps.push(ms) },
    );
    expect(s.offsets).toEqual([0, CHUNK_BYTES]);
    expect(sleeps).toEqual([1000]);
    expect(s.received()).toBe(size);
  });

  it('gives up after its tries, and stops at once on a refusal', async () => {
    const s = server(10);
    const down: ChunkSender = async () => ({ status: 502, body: null });
    await expect(
      sendFile(
        'P',
        file(10),
        'a.gpkg',
        {},
        { signal: new AbortController().signal },
        { fetchFn: s.fetchFn as never, sendChunk: down, sleep: noSleep },
      ),
    ).rejects.toMatchObject({ reason: { kind: 'network' } });
    const tooBig: ChunkSender = async () => ({ status: 413, body: { error: 'too_large' } });
    await expect(
      sendFile(
        'P',
        file(10),
        'a.gpkg',
        {},
        { signal: new AbortController().signal },
        { fetchFn: s.fetchFn as never, sendChunk: tooBig, sleep: noSleep },
      ),
    ).rejects.toMatchObject({ reason: { kind: 'refused', status: 413, code: 'too_large' } });
  });

  it('says why the server refused to start, with the fields', async () => {
    const fetchFn = vi.fn(async () =>
      json(422, { error: 'invalid', fields: { filename: 'unsupported_format' } }),
    );
    await expect(
      sendFile(
        'P',
        file(1),
        'a.shp',
        {},
        { signal: new AbortController().signal },
        { fetchFn: fetchFn as never },
      ),
    ).rejects.toMatchObject({
      reason: {
        kind: 'refused',
        status: 422,
        code: 'invalid',
        fields: { filename: 'unsupported_format' },
      },
    });
  });

  it('cancels the upload on the server when aborted', async () => {
    const s = server(2 * CHUNK_BYTES);
    const abort = new AbortController();
    const stuck: ChunkSender = (_u, _o, _c, _p, signal) =>
      new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(new SendFailure({ kind: 'aborted' }))),
      );
    const sending = sendFile(
      'P',
      file(2 * CHUNK_BYTES),
      'a.gpkg',
      {},
      { signal: abort.signal },
      { fetchFn: s.fetchFn as never, sendChunk: stuck, sleep: noSleep },
    );
    await vi.waitFor(() => expect(s.fetchFn).toHaveBeenCalledTimes(1));
    abort.abort();
    await expect(sending).rejects.toMatchObject({ reason: { kind: 'aborted' } });
    expect(
      s.fetchFn.mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === 'DELETE'),
    ).toBe(true);
  });

  it('tries a chunk cut short (400 broken) again, and resumes an upload made before from the server offset', async () => {
    const size = 2 * CHUNK_BYTES;
    const s = server(size);
    let cut = 1;
    const brittle: ChunkSender = async (url, offset, chunk, onProgress, signal) => {
      if (offset === 0 && cut-- > 0) return { status: 400, body: { error: 'broken' } };
      return s.ok(url, offset, chunk, onProgress, signal);
    };
    await sendFile(
      'P',
      file(size),
      'a.gpkg',
      {},
      { signal: new AbortController().signal },
      { fetchFn: s.fetchFn as never, sendChunk: brittle, sleep: noSleep },
    );
    expect(s.received()).toBe(size);
    // A new page: the same upload, from where the server is.
    const again = server(size);
    await again.ok('', 0, file(CHUNK_BYTES), () => {}, new AbortController().signal);
    const created = vi.fn();
    await sendFile(
      'P',
      file(size),
      'a.gpkg',
      {},
      { signal: new AbortController().signal, resume: 'u1', onCreated: created },
      { fetchFn: again.fetchFn as never, sendChunk: again.ok, sleep: noSleep },
    );
    expect(again.offsets).toEqual([0, CHUNK_BYTES]);
    expect(created).not.toHaveBeenCalled();
    expect(
      again.fetchFn.mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === 'POST'),
    ).toBe(false);
  });
});
