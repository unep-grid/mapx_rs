// SPDX-License-Identifier: GPL-3.0-or-later
import {
  accessOf,
  activeFacetCount,
  facetCounts,
  matchesFacets,
  NO_FACETS,
  toggleFacet,
} from './facets';
import type { ViewItem } from './types';

const v = (id: string, type: ViewItem['type'], isPublic: boolean): ViewItem => ({
  id,
  versionId: '1',
  type,
  projectId: null,
  modifiedAt: null,
  editable: false,
  metadataCheck: null,
  vector: null,
  raster: null,
  title: { en: id },
  collections: [],
  extent: null,
  isPublic,
});

const VIEWS = [
  v('a', 'vt', true),
  v('b', 'vt', false),
  v('c', 'rt', true),
  v('d', 'sm', true),
  v('e', 'cc', false),
];

describe('facets', () => {
  it('reads access from the public flag', () => {
    expect(accessOf(v('x', 'vt', true))).toBe('public');
    expect(accessOf(v('x', 'vt', false))).toBe('restricted');
  });

  it('matches everything when nothing is selected', () => {
    expect(VIEWS.every((x) => matchesFacets(x, NO_FACETS))).toBe(true);
    expect(activeFacetCount(NO_FACETS)).toBe(0);
  });

  it('ORs values within a facet and ANDs facets', () => {
    let f = toggleFacet(NO_FACETS, 'type', 'vt');
    f = toggleFacet(f, 'type', 'rt');
    expect(VIEWS.filter((x) => matchesFacets(x, f)).map((x) => x.id)).toEqual(['a', 'b', 'c']);
    f = toggleFacet(f, 'access', 'public');
    expect(VIEWS.filter((x) => matchesFacets(x, f)).map((x) => x.id)).toEqual(['a', 'c']);
    expect(activeFacetCount(f)).toBe(3);
  });

  it('toggles a value off again, without changing the input', () => {
    const on = toggleFacet(NO_FACETS, 'type', 'vt');
    expect(on.type.has('vt')).toBe(true);
    expect(NO_FACETS.type.size).toBe(0);
    expect(toggleFacet(on, 'type', 'vt').type.has('vt')).toBe(false);
  });

  it('counts each value under the other facets only (faceted counts)', () => {
    const f = toggleFacet(toggleFacet(NO_FACETS, 'type', 'vt'), 'access', 'public');
    const counts = facetCounts(VIEWS, f);
    // Types are counted among public views; access among vector views.
    expect(counts.type).toEqual({ vt: 1, rt: 1, sm: 1, cc: 0, vp: 0, vr: 0, gj: 0 });
    expect(counts.access).toEqual({ public: 1, restricted: 1 });
    expect(facetCounts(VIEWS, NO_FACETS)).toEqual({
      type: { vt: 2, rt: 1, sm: 1, cc: 1, vp: 0, vr: 0, gj: 0 },
      access: { public: 3, restricted: 2 },
    });
  });
});
