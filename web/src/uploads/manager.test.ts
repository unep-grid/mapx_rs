// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';

import { canSend, createManager } from './manager';
import { SendFailure, type sendFile } from './transport';

const f = (name: string, body = 'x') => new File([body], name);

describe('upload manager', () => {
  it('adds files as datasets with legacy defaults, and opens', () => {
    const m = createManager(vi.fn(), () => {});
    m.addFiles([f('rivers.gpkg'), f('stats.csv'), f('notes.txt')]);
    const [gpkg, csv, txt] = m.getSnapshot().items;
    expect(m.getSnapshot().open).toBe(true);
    expect(gpkg).toMatchObject({ title: 'rivers', options: { createView: true, enableWms: false, enableDownload: false, sourceSrs: null, attribute: null } });
    // A table: no view.
    expect(csv?.options.createView).toBe(false);
    expect(txt && canSend(txt)).toBe(false);
  });

  it('sends a dataset with its options, then the server imports it', async () => {
    const send = vi.fn(async (_p: string, _b: Blob, _n: string, _o: unknown, hooks: { onCreated?: (id: string) => void; onProgress?: (s: number, t: number) => void }) => {
      hooks.onCreated?.('u1');
      hooks.onProgress?.(1, 1);
      return { id: 'u1', offset: 1, size: 1, state: 'queued' };
    });
    const started = vi.fn();
    const m = createManager(send as unknown as typeof sendFile, started);
    m.addFiles([f('rivers.gpkg')]);
    const key = m.getSnapshot().items[0]?.key ?? '';
    m.update(key, { title: ' Rivers 2024 ', options: { enableDownload: true, sourceSrs: 2056, attribute: 'kind' } });
    await m.send(key, 'P', 'fr');
    expect(send.mock.calls[0]?.slice(0, 4)).toEqual(['P', expect.any(File), 'rivers.gpkg', { title: 'Rivers 2024', language: 'fr', enableDownload: true, enableWms: false, createView: true, sourceSrs: 2056, attribute: 'kind' }]);
    expect(m.getSnapshot().items[0]).toMatchObject({ state: 'sent' });
    expect(started).toHaveBeenCalled();
  });

  it('takes a local view as a GeoJSON file, once, with its attributes and no coordinate system to give', async () => {
    const send = vi.fn(async () => ({ id: 'u1', offset: 1, size: 1, state: 'queued' }));
    const m = createManager(send as unknown as typeof sendFile, () => {});
    const view = { id: 'MX-GJ-A', title: 'Lakes', geojson: { type: 'FeatureCollection', features: [] }, attributes: ['name', 'depth'] };
    m.addLocal(view);
    m.addLocal(view);
    expect(m.getSnapshot().items).toHaveLength(1);
    const item = m.getSnapshot().items[0];
    expect(item).toMatchObject({ title: 'Lakes', attributes: ['name', 'depth'], localView: 'MX-GJ-A', source: { filename: 'Lakes.geojson' } });
    m.update(item?.key ?? '', { options: { sourceSrs: 2056 } });
    await m.send(item?.key ?? '', 'P', 'en');
    expect((send.mock.calls[0] as unknown[])[3]).not.toHaveProperty('sourceSrs');
  });

  it('says why a dataset could not be sent, and can be sent again', async () => {
    const send = vi.fn().mockRejectedValueOnce(new SendFailure({ kind: 'refused', status: 429, code: 'too_many_uploads' }));
    const m = createManager(send as unknown as typeof sendFile, () => {});
    m.addFiles([f('a.gpkg')]);
    const key = m.getSnapshot().items[0]?.key ?? '';
    await m.send(key, 'P', 'en');
    expect(m.getSnapshot().items[0]).toMatchObject({ state: 'failed', error: 'too_many_uploads' });
    expect(canSend(m.getSnapshot().items[0] as never)).toBe(true);
  });

  it('keeps what is being sent on reset', async () => {
    let release = () => {};
    const send = vi.fn(() => new Promise((r) => (release = () => r({ id: 'u', offset: 1, size: 1, state: 'queued' }))));
    const m = createManager(send as unknown as typeof sendFile, () => {});
    m.addFiles([f('a.gpkg'), f('b.gpkg')]);
    const key = m.getSnapshot().items[0]?.key ?? '';
    const sending = m.send(key, 'P', 'en');
    await vi.waitFor(() => expect(send).toHaveBeenCalled());
    m.reset();
    expect(m.getSnapshot().items.map((i) => i.title)).toEqual(['a']);
    release();
    await sending;
  });

  it('"Upload all" sends each dataset and clears the sent ones from the list, keeping a failed one', async () => {
    const send = vi.fn(async (_p: string, _b: Blob, name: string) => {
      if (name === 'bad.gpkg') throw new SendFailure({ kind: 'network' });
      return { id: 'u', offset: 1, size: 1, state: 'queued' };
    });
    const m = createManager(send as unknown as typeof sendFile, () => {});
    m.addFiles([f('a.gpkg'), f('stats.csv'), f('bad.gpkg'), f('notes.txt')]);
    await m.sendAll('P', 'en');
    expect(send).toHaveBeenCalledTimes(3);
    expect(m.getSnapshot().items.map((i) => [i.title, i.state])).toEqual([
      ['bad', 'failed'],
      ['notes', 'ready'],
    ]);
  });
});
