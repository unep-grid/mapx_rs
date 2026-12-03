// SPDX-License-Identifier: GPL-3.0-or-later
import {
  accessOf,
  activeFacetCount,
  facetCounts,
  type Facets,
  featuresOf,
  matchesFacets,
  NO_FACETS,
  toggleFacet,
} from './facets';
import type { ViewItem } from './types';
import { viewType } from './view-types';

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
    expect(counts.type).toEqual({ vt: 1, rt: 1, sm: 1, cc: 0, vp: 0, vr: 0, vz: 0, gj: 0 });
    expect(counts.access).toEqual({ public: 1, restricted: 1 });
    const all = facetCounts(VIEWS, NO_FACETS);
    expect(all.type).toEqual({ vt: 2, rt: 1, sm: 1, cc: 1, vp: 0, vr: 0, vz: 0, gj: 0 });
    expect(all.access).toEqual({ public: 3, restricted: 2 });
  });
});

describe('facets: features and rights', () => {
  const CTX = { project: 'P1' };
  const base = v('x', 'vt', true);
  const spec = (over: Partial<NonNullable<ViewItem['vector']>>) =>
    ({
      attribute: null,
      attributeType: null,
      names: [],
      custom: null,
      ...over,
    }) as unknown as NonNullable<ViewItem['vector']>;
  const W = [
    {
      ...base,
      id: 'dash',
      projectId: 'P1',
      editable: true,
      dashboard: {
        widgets: [{ key: 'w0', kind: 'legacy', width: 'sm', height: 'sm' }],
        layout: 'fit',
        closed: false,
      },
    },
    {
      ...base,
      id: 'time',
      projectId: 'P2',
      vector: spec({ attribute: 'mx_t0', names: ['mx_t0'] }),
    },
    {
      ...base,
      id: 'custom',
      projectId: 'P1',
      editable: true,
      vector: spec({
        custom: { type: 'fill', paint: {}, layout: {}, filter: null, minzoom: 0, maxzoom: 22 },
      }),
    },
    { ...base, id: 'plain', projectId: null },
  ] as ViewItem[];
  const ids = (f: Facets) => W.filter((x) => matchesFacets(x, f, undefined, CTX)).map((x) => x.id);

  it('reads the features of a view', () => {
    expect(W.map((x) => featuresOf(x))).toEqual([['dashboard'], ['time'], ['custom'], []]);
  });

  it('counts the widgets a view type declares as a dashboard', () => {
    const rt = viewType('rt');
    const before = rt.widgets;
    rt.widgets = () => [{ key: 'time', kind: 'time', width: 'md', height: 'sm' }];
    try {
      expect(featuresOf(v('r', 'rt', true))).toEqual(['dashboard']);
    } finally {
      rt.widgets = before;
    }
  });

  it('ORs features: a view passes with any picked one', () => {
    let f = toggleFacet(NO_FACETS, 'feature', 'dashboard');
    expect(ids(f)).toEqual(['dash']);
    f = toggleFacet(f, 'feature', 'time');
    expect(ids(f)).toEqual(['dash', 'time']);
  });

  it('filters editable views, and views of the current project or from others', () => {
    expect(ids(toggleFacet(NO_FACETS, 'edit', 'editable'))).toEqual(['dash', 'custom']);
    expect(ids(toggleFacet(NO_FACETS, 'edit', 'readonly'))).toEqual(['time', 'plain']);
    // Editable in its own project only: shown in another one, it reads only (as its actions).
    const shared = { ...W[1], editable: true } as ViewItem;
    expect(matchesFacets(shared, toggleFacet(NO_FACETS, 'edit', 'readonly'), undefined, CTX)).toBe(
      true,
    );
    expect(
      matchesFacets(shared, toggleFacet(NO_FACETS, 'edit', 'editable'), undefined, {
        project: 'P2',
      }),
    ).toBe(true);
    // A view without a project (local file) belongs to the map in use.
    expect(ids(toggleFacet(NO_FACETS, 'origin', 'project'))).toEqual(['dash', 'custom', 'plain']);
    expect(ids(toggleFacet(NO_FACETS, 'origin', 'external'))).toEqual(['time']);
  });

  it('counts features, editing and origin', () => {
    const c = facetCounts(W, toggleFacet(NO_FACETS, 'edit', 'editable'), CTX);
    expect(c.feature).toEqual({ dashboard: 1, time: 0, custom: 1 });
    expect(c.edit).toEqual({ editable: 2, readonly: 2 });
    expect(c.origin).toEqual({ project: 2, external: 0 });
    expect(activeFacetCount(toggleFacet(NO_FACETS, 'origin', 'external'))).toBe(1);
  });
});
