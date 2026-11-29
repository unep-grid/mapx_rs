// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';

import { canSend, createManager, type UploadStatus } from './manager';
import { SendFailure, type sendFile } from './transport';

const f = (name: string, body = 'x') => new File([body], name);
const okSend = () => vi.fn(async () => ({ id: 'u1', offset: 1, size: 1, state: 'queued' }));

function make(send = okSend(), status: UploadStatus = async () => null) {
  const started = vi.fn();
  const m = createManager(send as unknown as typeof sendFile, started, status);
  m.setScope('u1', 'P');
  return { m, send, started };
}

describe('upload manager', () => {
  it('adds files as datasets with legacy defaults, and opens', () => {
    const { m } = make();
    m.addFiles([f('rivers.gpkg'), f('stats.csv'), f('notes.txt')]);
    const [gpkg, csv, txt] = m.getSnapshot().items;
    expect(m.getSnapshot().open).toBe(true);
    expect(gpkg).toMatchObject({
      title: 'rivers',
      owner: 'u1',
      project: 'P',
      options: {
        createView: true,
        enableWms: false,
        enableDownload: false,
        sourceSrs: null,
        attribute: null,
      },
    });
    expect(csv?.options.createView).toBe(false);
    expect(txt && canSend(txt)).toBe(false);
  });

  it('sends a dataset with its options to the project it was added in', async () => {
    const send = vi.fn(
      async (
        _p: string,
        _b: Blob,
        _n: string,
        _o: unknown,
        hooks: { onCreated?: (id: string) => void },
      ) => {
        hooks.onCreated?.('u1');
        return { id: 'u1', offset: 1, size: 1, state: 'queued' };
      },
    );
    const { m, started } = make(send as never);
    m.addFiles([f('rivers.gpkg')]);
    const key = m.getSnapshot().items[0]?.key ?? '';
    m.update(key, {
      title: ' Rivers 2024 ',
      options: { enableDownload: true, sourceSrs: 2056, attribute: ' Road name ' },
    });
    await m.send(key, 'fr');
    expect(send.mock.calls[0]?.slice(0, 4)).toEqual([
      'P',
      expect.any(File),
      'rivers.gpkg',
      {
        title: 'Rivers 2024',
        language: 'fr',
        enableDownload: true,
        enableWms: false,
        createView: true,
        sourceSrs: 2056,
        attribute: 'Road name',
      },
    ]);
    expect(m.getSnapshot().items[0]).toMatchObject({ state: 'sent', uploadId: 'u1' });
    expect(started).toHaveBeenCalledWith('u1');
  });

  it('keeps datasets to their user and project: another user drops them, another project hides them', () => {
    const { m } = make();
    m.addFiles([f('secret.gpkg')]);
    m.setScope('u1', 'Q');
    expect(m.getSnapshot().items).toEqual([]);
    m.setScope('u1', 'P');
    expect(m.getSnapshot().items).toHaveLength(1);
    m.setScope('u2', 'P');
    expect(m.getSnapshot().items).toEqual([]);
    m.setScope('u1', 'P');
    expect(m.getSnapshot().items).toEqual([]);
  });

  it('takes a local view as a GeoJSON file, once, with its attributes and no coordinate system to give', async () => {
    const { m, send } = make();
    const view = {
      id: 'MX-GJ-A',
      title: 'Lakes',
      blob: new Blob(['{"type":"FeatureCollection","features":[]}']),
      attributes: ['name', 'depth'],
    };
    m.addLocal(view);
    m.addLocal(view);
    expect(m.getSnapshot().items).toHaveLength(1);
    const item = m.getSnapshot().items[0];
    expect(item).toMatchObject({
      title: 'Lakes',
      attributes: ['name', 'depth'],
      localView: 'MX-GJ-A',
      source: { filename: 'Lakes.geojson' },
    });
    m.update(item?.key ?? '', { options: { sourceSrs: 2056 } });
    await m.send(item?.key ?? '', 'en');
    expect((send.mock.calls[0] as unknown[])[3]).not.toHaveProperty('sourceSrs');
  });

  it('adds a local view read in another scope nowhere (the user or project changed since the click)', () => {
    const { m } = make();
    const at = m.scope();
    m.setScope('u1', 'Q');
    m.addLocal({ id: 'MX-GJ-A', title: 'Lakes', blob: new Blob(['{}']), attributes: [] }, at);
    expect(m.getSnapshot().items).toEqual([]);
    m.setScope('u1', 'P');
    expect(m.getSnapshot().items).toEqual([]);
    m.addLocal({ id: 'MX-GJ-A', title: 'Lakes', blob: new Blob(['{}']), attributes: [] }, at);
    expect(m.getSnapshot().items).toHaveLength(1);
  });

  it('tries again with the same upload: resumed while receiving, done when the server has it all', async () => {
    const send = vi
      .fn()
      .mockImplementationOnce(
        async (
          _p: string,
          _b: Blob,
          _n: string,
          _o: unknown,
          hooks: { onCreated?: (id: string) => void },
        ) => {
          hooks.onCreated?.('u9');
          throw new SendFailure({ kind: 'network' });
        },
      )
      .mockResolvedValue({ id: 'u9', offset: 1, size: 1, state: 'queued' });
    let state = 'receiving';
    const { m } = make(send as never, async () => ({ id: 'u9', offset: 0, size: 1, state }));
    m.addFiles([f('a.gpkg')]);
    const key = m.getSnapshot().items[0]?.key ?? '';
    await m.send(key, 'en');
    expect(m.getSnapshot().items[0]).toMatchObject({
      state: 'failed',
      error: 'network',
      uploadId: 'u9',
    });
    await m.send(key, 'en');
    expect((send.mock.calls[1] as unknown[])[4]).toMatchObject({ resume: 'u9' });
    // Lost answer, all there: no second upload.
    const again = make(send as never, async () => ({
      id: 'u9',
      offset: 1,
      size: 1,
      state: (state = 'importing'),
    }));
    again.m.addFiles([f('b.gpkg')]);
    const k2 = again.m.getSnapshot().items[0]?.key ?? '';
    send.mockImplementationOnce(
      async (
        _p: string,
        _b: Blob,
        _n: string,
        _o: unknown,
        hooks: { onCreated?: (id: string) => void },
      ) => {
        hooks.onCreated?.('u10');
        throw new SendFailure({ kind: 'network' });
      },
    );
    await again.m.send(k2, 'en');
    const calls = send.mock.calls.length;
    await again.m.send(k2, 'en');
    expect(send.mock.calls.length).toBe(calls);
    expect(again.m.getSnapshot().items[0]?.state).toBe('sent');
  });

  it('"Upload all" sends each dataset once and clears the sent ones, keeping a failed one; one batch at a time', async () => {
    const send = vi.fn(async (_p: string, _b: Blob, name: string) => {
      if (name === 'bad.gpkg') throw new SendFailure({ kind: 'network' });
      return { id: 'u', offset: 1, size: 1, state: 'queued' };
    });
    const { m } = make(send as never);
    m.addFiles([f('a.gpkg'), f('stats.csv'), f('bad.gpkg'), f('notes.txt')]);
    const first = m.sendAll('en');
    const second = m.sendAll('en');
    await Promise.all([first, second]);
    expect(send).toHaveBeenCalledTimes(3);
    expect(m.getSnapshot().items.map((i) => [i.title, i.state])).toEqual([
      ['bad', 'failed'],
      ['notes', 'ready'],
    ]);
  });

  it('puts a missing part on its card, even picked with "Add files…"', () => {
    const { m } = make();
    m.addFiles([f('roads.shp'), f('roads.dbf'), f('roads.shx')]);
    expect(m.getSnapshot().items[0]?.source.issues).toEqual([{ code: 'missing_part', ext: 'prj' }]);
    m.addFiles([f('roads.prj'), f('lakes.gpkg')]);
    const [roads, lakes] = m.getSnapshot().items;
    expect(roads?.source.issues).toEqual([]);
    expect(lakes?.title).toBe('lakes');
  });
});
