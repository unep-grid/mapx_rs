// SPDX-License-Identifier: GPL-3.0-or-later
import { createSourceSearch, decodeSourcePage, sourceSearchQuery } from './search';

const request = { text: '', filters: {}, sort: 'title', offset: 0 };

describe('sourceSearchQuery', () => {
  it('asks for everything readable by default', () => {
    expect(sourceSearchQuery({ project: 'P' }, request)).toBe('');
  });

  it('sends the scope of the caller and the filters of the user', () => {
    const query = sourceSearchQuery(
      {
        project: 'P',
        accept: ['vector', 'tabular'],
        capability: 'edit',
        exclude: ['mx_a', 'mx_b'],
        lang: 'fr',
      },
      {
        text: 'to remove',
        filters: {
          geometry: 'point',
          editor: '7',
          tag: 'water',
          from: '2026-01-01',
          to: '2026-03-31',
          rows_min: '10',
        },
        sort: 'largest',
        offset: 30,
      },
    );
    expect(Object.fromEntries(new URLSearchParams(query))).toEqual({
      q: 'to remove',
      accept: 'tabular',
      geometry: 'point',
      editor: '7',
      tag: 'water',
      from: '2026-01-01',
      to: '2026-03-31',
      rows_min: '10',
      capability: 'edit',
      exclude: 'mx_b',
      sort: 'rows',
      desc: '1',
      lang: 'fr',
      offset: '30',
    });
    expect(new URLSearchParams(query).getAll('accept')).toEqual(['vector', 'tabular']);
    expect(new URLSearchParams(query).getAll('exclude')).toEqual(['mx_a', 'mx_b']);
  });

  it('sends the scope apart from the filters: the server narrows, never widens', () => {
    const scope = { project: 'P', accept: ['vector', 'tabular'], geometry: ['polygon'] } as const;
    const sent = new URLSearchParams(
      sourceSearchQuery(scope, { ...request, filters: { type: 'cog', geometry: 'point' } }),
    );
    expect(sent.getAll('accept')).toEqual(['vector', 'tabular']);
    expect(sent.getAll('accept_geometry')).toEqual(['polygon']);
    expect(sent.getAll('type')).toEqual(['cog']);
    expect(sent.getAll('geometry')).toEqual(['point']);
    expect(
      new URLSearchParams(sourceSearchQuery({ project: 'P' }, { ...request, sort: 'recent' })).get(
        'sort',
      ),
    ).toBe('modified');
  });
});

describe('decodeSourcePage', () => {
  it('reads a page and its facets', () => {
    const page = decodeSourcePage({
      total: 2,
      next: null,
      items: [
        {
          id: 'mx_points',
          type: 'vector',
          title: { en: 'to remove', fr: 3 },
          geometry: ['point', 'cube'],
          editor: { id: 4, email: 'ada@example.org' },
          modifiedAt: '2026-01-10T00:00:00Z',
          rows: 40,
          fields: 1,
          bytes: null,
          views: 2,
          tags: ['water', 7],
          editable: true,
        },
        { id: 'mx_cog', type: 'tiff', editor: { id: 5, email: null }, rows: -1 },
        { title: {} },
      ],
      facets: {
        type: { vector: 1, cog: 'x' },
        editor: [{ id: 4, email: 'ada@example.org', count: 1 }, { id: 'no' }],
      },
    });
    expect(page.total).toBe(2);
    expect(page.next).toBeNull();
    expect(page.items).toEqual([
      {
        id: 'mx_points',
        type: 'vector',
        title: { en: 'to remove' },
        geometry: ['point'],
        editor: { id: 4, email: 'ada@example.org' },
        modifiedAt: '2026-01-10T00:00:00Z',
        rows: 40,
        fields: 1,
        bytes: null,
        views: 2,
        tags: ['water'],
        editable: true,
      },
      {
        id: 'mx_cog',
        type: undefined,
        title: {},
        geometry: [],
        editor: { id: 5, email: null },
        modifiedAt: null,
        rows: null,
        fields: null,
        bytes: null,
        views: null,
        tags: [],
        editable: false,
      },
    ]);
    expect(page.facets).toEqual({
      type: { vector: 1 },
      geometry: {},
      tag: {},
      editor: [{ id: 4, email: 'ada@example.org', count: 1 }],
    });
  });

  it('reads anything else as an empty page', () => {
    expect(decodeSourcePage(null).items).toEqual([]);
    expect(decodeSourcePage('x').total).toBe(0);
  });
});

describe('createSourceSearch', () => {
  it('asks the project route and rejects on a refusal', async () => {
    const fetchFn = vi.fn(async () =>
      Response.json({ items: [{ id: 'mx_a' }], total: 1, next: null }),
    );
    const search = createSourceSearch(fetchFn as unknown as typeof fetch);
    const signal = new AbortController().signal;
    const page = await search({ project: 'MX-A B' }, { ...request, text: 'a' }, signal);
    expect(fetchFn).toHaveBeenCalledWith('/api/projects/MX-A%20B/sources/search?q=a', {
      credentials: 'same-origin',
      signal,
    });
    expect(page.items.map((i) => i.id)).toEqual(['mx_a']);

    fetchFn.mockResolvedValueOnce(new Response('', { status: 403 }));
    await expect(search({ project: 'P' }, request, signal)).rejects.toThrow('403');
  });
});
