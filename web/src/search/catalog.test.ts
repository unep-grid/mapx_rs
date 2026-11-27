// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';

import { decodeCatalog, marked, searchCatalog, unmarked } from './catalog';

describe('marked', () => {
  it('splits a text on its match marks', () => {
    expect(marked('Global \u0002Forest\u0003 Cover')).toEqual([
      ['Global ', false],
      ['Forest', true],
      [' Cover', false],
    ]);
    expect(marked('<b>x</b>')).toEqual([['<b>x</b>', false]]);
    expect(unmarked('a\u0002b\u0003')).toBe('ab');
  });
});

describe('decodeCatalog', () => {
  it('keeps usable hits and the counts by type', () => {
    expect(decodeCatalog({ hits: [{ id: 'V', type: 'vt', title: 'T', project: { id: 'P', title: 'W' } }, { title: 'no id' }], total: 3, types: { vt: 2, rt: 'x' } })).toEqual({
      hits: [{ id: 'V', type: 'vt', title: 'T', abstract: '', project: { id: 'P', title: 'W' } }],
      total: 3,
      types: { vt: 2 },
    });
    expect(decodeCatalog(null)).toBeNull();
  });
});

describe('searchCatalog', () => {
  it('asks the search route, null on an error', async () => {
    const ok = vi.fn().mockResolvedValue(new Response(JSON.stringify({ hits: [], total: 0, types: {} })));
    await searchCatalog({ q: 'lac é', lang: 'fr', type: 'rt', offset: 20, limit: 20 }, undefined, ok);
    expect(ok.mock.calls[0]?.[0]).toBe('/api/search/views?q=lac+%C3%A9&lang=fr&offset=20&limit=20&type=rt');
    const down = vi.fn().mockResolvedValue(new Response('{}', { status: 503 }));
    expect(await searchCatalog({ q: '', lang: 'en', type: null, offset: 0, limit: 20 }, undefined, down)).toBeNull();
  });
});
