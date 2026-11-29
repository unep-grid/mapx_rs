// SPDX-License-Identifier: GPL-3.0-or-later
// Facets of the views filter (docs/views.md): view type and access. Values
// of one facet are alternatives (OR); facets combine (AND). Counts are
// faceted: a value counts the views that would show if it alone were picked
// in its facet, given the other facets.
import { ITEM_TYPES, type ItemType, type ViewItem } from './types';

export const ACCESS = ['public', 'restricted'] as const;
export type Access = (typeof ACCESS)[number];

export interface Facets {
  type: ReadonlySet<ItemType>;
  access: ReadonlySet<Access>;
}
export type FacetName = keyof Facets;
type FacetValue<K extends FacetName> = Facets[K] extends ReadonlySet<infer V> ? V : never;

export const NO_FACETS: Facets = { type: new Set(), access: new Set() };

export const accessOf = (view: ViewItem): Access => (view.isPublic ? 'public' : 'restricted');

const valueOf: { [K in FacetName]: (view: ViewItem) => FacetValue<K> } = {
  type: (view) => view.type,
  access: accessOf,
};

const NAMES: readonly FacetName[] = ['type', 'access'];

/** Whether `view` passes every facet but `skip`. */
export function matchesFacets(view: ViewItem, facets: Facets, skip?: FacetName): boolean {
  return NAMES.every((name) => {
    if (name === skip) return true;
    const picked = facets[name] as ReadonlySet<string>;
    return picked.size === 0 || picked.has(valueOf[name](view));
  });
}

/** Selected values, all facets together. */
export const activeFacetCount = (facets: Facets): number =>
  NAMES.reduce((n, name) => n + facets[name].size, 0);

export function toggleFacet<K extends FacetName>(
  facets: Facets,
  name: K,
  value: FacetValue<K>,
): Facets {
  const next = new Set<FacetValue<K>>(facets[name] as ReadonlySet<FacetValue<K>>);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return { ...facets, [name]: next };
}

export interface FacetCounts {
  type: Record<ItemType, number>;
  access: Record<Access, number>;
}

export function facetCounts(views: readonly ViewItem[], facets: Facets): FacetCounts {
  const counts: FacetCounts = {
    type: Object.fromEntries(ITEM_TYPES.map((t) => [t, 0])) as Record<ItemType, number>,
    access: { public: 0, restricted: 0 },
  };
  for (const view of views) {
    if (matchesFacets(view, facets, 'type')) counts.type[view.type] += 1;
    if (matchesFacets(view, facets, 'access')) counts.access[accessOf(view)] += 1;
  }
  return counts;
}
