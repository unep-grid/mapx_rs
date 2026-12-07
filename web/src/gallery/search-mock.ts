// SPDX-License-Identifier: GPL-3.0-or-later
// A resolver over a fixed list, for the gallery and the tests of the search
// browser: the shape a server resolver has (text, filters, sort, pages,
// facets), without a server.
import { Database, Grid3x3, Table } from 'lucide-react';

import type { SearchPage, SearchRequest, SearchResolver } from '@/components/search-browser';

export interface MockSource {
  id: string;
  title: string;
  type: 'vector' | 'tabular' | 'cog';
  geometry: string;
  rows: number;
  modified: string;
  editor: string;
}

/** What the mock server says of the matches. */
export interface MockFacets {
  type: Record<string, number>;
  geometry: Record<string, number>;
}

const KINDS = [
  ['vector', 'polygon'],
  ['vector', 'point'],
  ['tabular', ''],
  ['vector', 'line'],
  ['cog', ''],
] as const;

/** Three homonyms first: only their facts tell them apart. */
export const MOCK_SOURCES: MockSource[] = [
  ...['polygon', 'point', ''].map((geometry, i): MockSource => ({
    id: `mx_to_remove_${i + 1}`,
    title: 'to remove',
    type: geometry ? 'vector' : 'tabular',
    geometry,
    rows: [291, 948, 12][i] ?? 0,
    modified: `2026-0${i + 1}-10`,
    editor: 'ada@example.org',
  })),
  ...Array.from({ length: 40 }, (_, i): MockSource => {
    const [type, geometry] = KINDS[i % KINDS.length] ?? KINDS[0];
    return {
      id: `mx_layer_${String(i + 1).padStart(2, '0')}`,
      title: `Layer ${String(i + 1).padStart(2, '0')}`,
      type,
      geometry,
      rows: (i + 1) * 37,
      modified: `2026-${String((i % 12) + 1).padStart(2, '0')}-15`,
      editor: i % 3 ? 'ada@example.org' : 'lin@example.org',
    };
  }),
];

const PAGE = 10;
const ICONS = { vector: Database, tabular: Table, cog: Grid3x3 } as const;

const tally = (values: string[]) => {
  const counts: Record<string, number> = {};
  for (const v of values) if (v) counts[v] = (counts[v] ?? 0) + 1;
  return counts;
};

/** The answer of a server to `request`, over `all`. */
export function mockSearch(
  request: SearchRequest,
  all = MOCK_SOURCES,
): SearchPage<MockSource, MockFacets> {
  const q = request.text.toLowerCase();
  const matched = all.filter((s) => !q || s.title.toLowerCase().includes(q) || s.id.includes(q));
  const f = request.filters;
  const kept = matched
    .filter((s) => !f.type || s.type === f.type)
    .filter((s) => !f.geometry || s.geometry === f.geometry)
    .filter((s) => !f.from || s.modified >= f.from)
    .filter((s) => !f.to || s.modified <= f.to);
  const sorted = [...kept].sort((a, b) =>
    request.sort === 'rows' ? b.rows - a.rows : a.title.localeCompare(b.title),
  );
  const end = request.offset + PAGE;
  return {
    items: sorted.slice(request.offset, end),
    total: sorted.length,
    next: end < sorted.length ? end : null,
    facets: {
      type: tally(matched.map((s) => s.type)),
      geometry: tally(matched.map((s) => s.geometry)),
    },
  };
}

export const mockResolver: SearchResolver<MockSource, MockFacets> = {
  search: (request) => Promise.resolve(mockSearch(request)),
  row: (s) => ({
    id: s.id,
    title: s.title,
    icon: ICONS[s.type],
    meta: [s.type, s.geometry, `~${s.rows} rows`].filter(Boolean),
  }),
  filters: (facets) => [
    {
      kind: 'select',
      id: 'type',
      label: 'Type',
      options: Object.entries(facets?.type ?? {}).map(([value, count]) => ({
        value,
        label: value,
        count,
      })),
    },
    {
      kind: 'select',
      id: 'geometry',
      label: 'Vector geometry',
      options: Object.entries(facets?.geometry ?? {}).map(([value, count]) => ({
        value,
        label: value,
        count,
      })),
    },
    { kind: 'range', id: 'modified', label: 'Modified', type: 'date', from: 'from', to: 'to' },
  ],
  sorts: [
    { id: 'title', label: 'Title' },
    { id: 'rows', label: 'Size' },
  ],
};
