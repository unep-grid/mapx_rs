// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';

import { readCapabilities } from './wms-fetch';

const answer = (body: string, status = 200) => vi.fn(async () => new Response(body, { status }));
const xml = '<Capability><Layer><Name>a</Name><Title>A</Title><BoundingBox/></Layer></Capability>';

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
