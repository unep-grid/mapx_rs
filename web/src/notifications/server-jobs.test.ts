// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, describe, expect, it, vi } from 'vitest';

import { translate } from '@/i18n/translate';

import { createCenter } from './center';
import { memoryNotes } from './db';
import {
  POLL_MS,
  refreshServerJobs,
  type UploadRow,
  uploadNote,
  watchServerJobs,
} from './server-jobs';

const t = ((k: Parameters<typeof translate>[0], p?: Record<string, string | number>) =>
  translate(k, {}, p)) as never;
const row = (over: Partial<UploadRow>): UploadRow => ({
  id: 'u1',
  filename: 'rivers.gpkg',
  size: 200,
  offset: 50,
  state: 'receiving',
  progress: 0,
  createdAt: '2026-11-29T10:00:00Z',
  ...over,
});

afterEach(() => vi.useRealTimers());

describe('upload notes', () => {
  it('follow the upload: sending, waiting, importing, then imported or failed with its reason', () => {
    expect(uploadNote(row({}), 'P', 'u1', t)).toMatchObject({
      id: 'upload:u1',
      state: 'running',
      progress: 25,
      description: 'Sending the file',
      source: 'server',
    });
    expect(uploadNote(row({ state: 'queued' }), 'P', 'u1', t)).toMatchObject({
      state: 'running',
      progress: null,
    });
    expect(uploadNote(row({ state: 'importing', progress: 60 }), 'P', 'u1', t)).toMatchObject({
      progress: 60,
      description: 'Importing',
    });
    expect(uploadNote(row({ state: 'done' }), 'P', 'u1', t)).toMatchObject({
      state: 'done',
      level: 'success',
    });
    const warned = uploadNote(
      row({
        state: 'done',
        messages: [{ level: 'warning', code: 'invalid_geometries', count: 3 }],
      }),
      'P',
      'u1',
      t,
    );
    expect(warned).toMatchObject({ level: 'warning' });
    expect(warned.description).toContain('3 invalid geometries kept');
    const failed = uploadNote(row({ state: 'failed', error: { code: 'no_crs' } }), 'P', 'u1', t);
    expect(failed).toMatchObject({
      state: 'failed',
      level: 'error',
      description: 'The file has no coordinate system: give its EPSG code',
    });
    expect(
      uploadNote(
        row({ state: 'failed', error: { code: 'weird', detail: 'GDAL said' } }),
        'P',
        'u1',
        t,
      ).description,
    ).toBe('The import failed\nGDAL said');
    expect(uploadNote(row({ state: 'canceled' }), 'P', 'u1', t)).toMatchObject({
      description: 'Canceled',
    });
    expect(uploadNote(row({ state: 'canceled' }), 'P', 'u1', t).state).toBeUndefined();
  });

  it('are read again only while a job runs, and when an upload starts', async () => {
    vi.useFakeTimers();
    const center = createCenter({ db: memoryNotes() });
    center.setScope('u1', 'P');
    let rows: UploadRow[] = [row({ state: 'importing', progress: 10 })];
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ uploads: rows, userId: 1 })));
    const stop = watchServerJobs(center, 'P', 'u1', t, fetchFn as never);
    await vi.waitFor(() => expect(center.getSnapshot().notes).toHaveLength(1));
    expect(fetchFn).toHaveBeenCalledWith('/api/projects/P/uploads', expect.anything());
    rows = [row({ state: 'done' })];
    await vi.advanceTimersByTimeAsync(POLL_MS);
    await vi.waitFor(() => expect(center.getSnapshot().notes[0]?.state).toBe('done'));
    const calls = fetchFn.mock.calls.length;
    // Nothing runs: no more reads by themselves.
    await vi.advanceTimersByTimeAsync(10 * POLL_MS);
    expect(fetchFn.mock.calls.length).toBe(calls);
    refreshServerJobs();
    await vi.waitFor(() => expect(fetchFn.mock.calls.length).toBe(calls + 1));
    stop();
    expect(center.getSnapshot().notes).toHaveLength(0);
  });

  it('try again after a failed read while a job ran, and clear on a refusal', async () => {
    vi.useFakeTimers();
    const center = createCenter({ db: memoryNotes() });
    center.setScope('u1', 'P');
    const answers: (() => Response)[] = [
      () => new Response(JSON.stringify({ uploads: [row({ state: 'importing' })], userId: 1 })),
      () => new Response('', { status: 503 }),
      () => new Response(JSON.stringify({ uploads: [row({ state: 'done' })], userId: 1 })),
      () => new Response('', { status: 403 }),
    ];
    const fetchFn = vi.fn(async () =>
      (answers.shift() ?? (() => new Response('', { status: 500 })))(),
    );
    const stop = watchServerJobs(center, 'P', 'u1', t, fetchFn as never);
    await vi.waitFor(() => expect(center.getSnapshot().running).toBe(1));
    await vi.advanceTimersByTimeAsync(POLL_MS);
    // The 503: kept, read again a little later.
    expect(center.getSnapshot().running).toBe(1);
    await vi.advanceTimersByTimeAsync(2000);
    await vi.waitFor(() => expect(center.getSnapshot().notes[0]?.state).toBe('done'));
    refreshServerJobs();
    await vi.waitFor(() => expect(center.getSnapshot().notes).toHaveLength(0));
    stop();
  });

  it('drop the uploads of another account (signed in in another tab)', async () => {
    const center = createCenter({ db: memoryNotes() });
    center.setScope('u1', 'P');
    const fetchFn = vi.fn(
      async () =>
        new Response(JSON.stringify({ uploads: [row({ state: 'importing' })], userId: 2 })),
    );
    const stop = watchServerJobs(center, 'P', 'u1', t, fetchFn as never);
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalled());
    await Promise.resolve();
    expect(center.getSnapshot().notes).toHaveLength(0);
    stop();
  });
});
