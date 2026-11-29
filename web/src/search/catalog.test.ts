// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';

import {
  activeFilters,
  decodeCatalog,
  marked,
  NO_FILTERS,
  searchCatalog,
  toggled,
  unmarked,
} from './catalog';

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
  it('keeps usable hits, their keywords, places and years, the facets and the place names', () => {
    expect(
      decodeCatalog({
        hits: [
          {
            id: 'V',
            type: 'vt',
            title: 'T',
            project: { id: 'P', title: 'W' },
            keywords: ['water', 3],
            gemet: ['lake'],
            places: ['CHE'],
            years: [2010, 2022],
          },
          { title: 'no id' },
        ],
        total: 3,
        facets: {
          types: { vt: 2, rt: 'x' },
          keywords: { water: 1 },
          gemet: null,
          places: { CHE: 1 },
        },
        places: { CHE: 'Switzerland', X: 3 },
      }),
    ).toEqual({
      hits: [
        {
          id: 'V',
          type: 'vt',
          title: 'T',
          abstract: '',
          project: { id: 'P', title: 'W' },
          keywords: ['water'],
          gemet: ['lake'],
          places: ['CHE'],
          years: [2010, 2022],
        },
      ],
      total: 3,
      next: 1,
      facets: { types: { vt: 2 }, keywords: { water: 1 }, gemet: {}, places: { CHE: 1 } },
      names: { CHE: 'Switzerland' },
    });
    expect(decodeCatalog({ hits: [{ id: 'V', years: [1, 'x'] }] })?.hits[0]?.years).toBeNull();
    expect(decodeCatalog(null)).toBeNull();
  });
});

describe('filters', () => {
  it('toggles values and counts the filters on', () => {
    const f = toggled(toggled(NO_FILTERS, 'keywords', 'water'), 'places', 'CHE');
    expect(f).toMatchObject({ keywords: ['water'], places: ['CHE'] });
    expect(toggled(f, 'keywords', 'water').keywords).toEqual([]);
    expect(activeFilters({ ...f, from: 2000 })).toBe(3);
    expect(activeFilters(NO_FILTERS)).toBe(0);
  });
});

describe('searchCatalog', () => {
  it('asks the search route with repeated filter keys, null on an error', async () => {
    const ok = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ hits: [], total: 0, facets: {} })));
    const filters = {
      ...NO_FILTERS,
      types: ['rt', 'vt'],
      keywords: ['a b'],
      gemet: ['lake'],
      places: ['CHE'],
      from: 2000,
      to: 2010,
    };
    await searchCatalog({ q: 'lac é', lang: 'fr', filters, offset: 20, limit: 20 }, undefined, ok);
    expect(ok.mock.calls[0]?.[0]).toBe(
      '/api/search/views?q=lac+%C3%A9&lang=fr&offset=20&limit=20&type=rt&type=vt&keyword=a+b&gemet=lake&place=CHE&from=2000&to=2010',
    );
    const down = vi.fn().mockResolvedValue(new Response('{}', { status: 503 }));
    expect(
      await searchCatalog(
        { q: '', lang: 'en', filters: NO_FILTERS, offset: 0, limit: 20 },
        undefined,
        down,
      ),
    ).toBeNull();
  });
});
