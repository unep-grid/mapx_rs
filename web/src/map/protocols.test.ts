// SPDX-License-Identifier: GPL-3.0-or-later
import { glyphLoader, tolerantPmtiles } from './protocols';

const TEMPLATE = 'http://h/basemap/fonts/{fontstack}/{range}.pbf';
const abort = () => new AbortController();

function fakeFetch(response: Response | Error) {
  return vi.fn(async (...args: [string, RequestInit?]) => {
    void args;
    if (response instanceof Error) throw response;
    return response;
  });
}

describe('glyphLoader', () => {
  it('fetches the glyph range from the configured template', async () => {
    const fetch = fakeFetch(new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'application/x-protobuf' } }));
    const load = glyphLoader(TEMPLATE, fetch);
    const res = await load({ url: 'mapx-glyphs://Noto%20Sans%20Regular/0-255' }, abort());
    expect(fetch.mock.calls[0]?.[0]).toBe('http://h/basemap/fonts/Noto%20Sans%20Regular/0-255.pbf');
    expect(new Uint8Array(res.data)).toEqual(new Uint8Array([1, 2, 3]));
  });

  it.each([
    ['a 404', new Response('nope', { status: 404 })],
    ['an HTML fallback page', new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })],
    ['a network error', new TypeError('Failed to fetch')],
  ])('answers an empty range for %s, so labels are skipped without errors', async (_name, response) => {
    const res = await glyphLoader(TEMPLATE, fakeFetch(response))({ url: 'mapx-glyphs://Noto%20Sans%20Regular/0-255' }, abort());
    expect(res.data.byteLength).toBe(0);
  });

  it('rethrows when the request was aborted', async () => {
    const ctl = abort();
    ctl.abort();
    const fetch = fakeFetch(new DOMException('aborted', 'AbortError'));
    await expect(glyphLoader(TEMPLATE, fetch)({ url: 'mapx-glyphs://F/0-255' }, ctl)).rejects.toThrow();
  });

  it('rejects malformed glyph URLs', async () => {
    await expect(glyphLoader(TEMPLATE, fakeFetch(new Response('')))({ url: 'mapx-glyphs://nothing' }, abort())).rejects.toThrow(
      /glyph URL/,
    );
  });
});

describe('tolerantPmtiles', () => {
  it('passes through what the archive answers and reports it ready', async () => {
    const onStatus = vi.fn();
    const inner = vi.fn(async () => ({ data: { tiles: ['pmtiles://http://h/w.pmtiles/{z}/{x}/{y}'], maxzoom: 6 } }));
    const load = tolerantPmtiles(inner, onStatus);
    const res = await load({ url: 'pmtiles://http://h/w.pmtiles', type: 'json' }, abort());
    expect(res.data).toEqual({ tiles: ['pmtiles://http://h/w.pmtiles/{z}/{x}/{y}'], maxzoom: 6 });
    expect(onStatus).toHaveBeenCalledWith('ready');
  });

  it('answers a world tile set with no data when the archive is missing', async () => {
    const onStatus = vi.fn();
    const load = tolerantPmtiles(async () => {
      throw new Error('Wrong magic number for PMTiles archive');
    }, onStatus);
    const json = await load({ url: 'pmtiles://http://h/w.pmtiles', type: 'json' }, abort());
    expect(json.data).toEqual({ tilejson: '3.0.0', tiles: ['pmtiles://http://h/w.pmtiles/{z}/{x}/{y}'], minzoom: 0, maxzoom: 0 });
    const tile = await load({ url: 'pmtiles://http://h/w.pmtiles/0/0/0', type: 'arrayBuffer' }, abort());
    expect((tile.data as Uint8Array).byteLength).toBe(0);
    expect(onStatus).toHaveBeenCalledWith('missing');
  });

  it('rethrows when the request was aborted', async () => {
    const ctl = abort();
    ctl.abort();
    const load = tolerantPmtiles(async () => {
      throw new DOMException('aborted', 'AbortError');
    }, vi.fn());
    await expect(load({ url: 'pmtiles://http://h/w.pmtiles/0/0/0', type: 'arrayBuffer' }, ctl)).rejects.toThrow();
  });
});
