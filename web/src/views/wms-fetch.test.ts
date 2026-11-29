// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';

import { readCapabilities } from './wms-fetch';

const answer = (body: string, status = 200) => vi.fn(async () => new Response(body, { status }));
const xml =
  '<WMT_MS_Capabilities><Capability><Layer><Name>a</Name><Title>A</Title><BoundingBox/></Layer></Capability></WMT_MS_Capabilities>';

describe('readCapabilities', () => {
  it('reads the layers, without credentials nor referrer', async () => {
    const fetchFn = answer(xml);
    expect(await readCapabilities('https://x.org/wms', fetchFn as unknown as typeof fetch)).toEqual(
      {
        ok: true,
        layers: [{ name: 'a', title: 'A' }],
      },
    );
    expect(fetchFn).toHaveBeenCalledWith(
      'https://x.org/wms',
      expect.objectContaining({ credentials: 'omit', referrerPolicy: 'no-referrer' }),
    );
  });

  it('says why it could not', async () => {
    const read = (f: unknown, max?: number) =>
      readCapabilities('https://x.org/wms', f as typeof fetch, max);
    expect(await read(answer(xml, 404))).toEqual({ ok: false, error: 'network' });
    expect(await read(answer('<html><body>oops'))).toEqual({ ok: false, error: 'not_wms' });
    expect(await read(answer(xml), 10)).toEqual({ ok: false, error: 'too_large' });
    expect(await read(vi.fn(async () => Promise.reject(new Error('cors'))))).toEqual({
      ok: false,
      error: 'network',
    });
  });
});

describe('readCapabilities, encodings', () => {
  it('decodes the encoding the answer or the document declares', async () => {
    // "Forêt" in ISO-8859-1 (ê = 0xEA).
    const bytes = (head: string) =>
      new Uint8Array([
        ...new TextEncoder().encode(`${head}<WMS_Capabilities><Layer><Name>f</Name><Title>For`),
        0xea,
        ...new TextEncoder().encode('t</Title><BoundingBox/></Layer></WMS_Capabilities>'),
      ]);
    const run = async (body: Uint8Array, type: string) =>
      readCapabilities(
        'https://x.org/wms',
        (async () =>
          new Response(new Uint8Array(body).buffer, {
            headers: { 'content-type': type },
          })) as unknown as typeof fetch,
      );
    expect(await run(bytes(''), 'text/xml; charset=ISO-8859-1')).toEqual({
      ok: true,
      layers: [{ name: 'f', title: 'Forêt' }],
    });
    expect(await run(bytes('<?xml version="1.0" encoding="ISO-8859-1"?>'), 'text/xml')).toEqual({
      ok: true,
      layers: [{ name: 'f', title: 'Forêt' }],
    });
    expect(await run(bytes(''), 'text/xml; charset=nope')).toEqual({ ok: false, error: 'not_wms' });
  });
});
