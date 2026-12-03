// SPDX-License-Identifier: GPL-3.0-or-later
// Facets of the views filter (docs/views.md): view type, features (dashboard,
// time, custom style) and rights (access, editing, origin). Values of one
// facet are alternatives (OR); facets combine (AND). A view has one value per
// facet, except features: it may have several or none. Counts are faceted: a
// value counts the views that would show if it alone were picked in its
// facet, given the other facets.
import { hasTime } from './filters';
import { ITEM_TYPES, type ItemType, type ViewItem } from './types';
import { viewType } from './view-types';

export const FEATURES = ['dashboard', 'time', 'custom'] as const;
export type Feature = (typeof FEATURES)[number];
export const ACCESS = ['public', 'restricted'] as const;
export type Access = (typeof ACCESS)[number];
export const EDIT = ['editable', 'readonly'] as const;
export type Edit = (typeof EDIT)[number];
export const ORIGIN = ['project', 'external'] as const;
export type Origin = (typeof ORIGIN)[number];

export interface Facets {
  type: ReadonlySet<ItemType>;
  feature: ReadonlySet<Feature>;
  access: ReadonlySet<Access>;
  edit: ReadonlySet<Edit>;
  origin: ReadonlySet<Origin>;
}
export type FacetName = keyof Facets;
type FacetValue<K extends FacetName> = Facets[K] extends ReadonlySet<infer V> ? V : never;

export const NO_FACETS: Facets = {
  type: new Set(),
  feature: new Set(),
  access: new Set(),
  edit: new Set(),
  origin: new Set(),
};

/** What the facets read besides the view: the project shown. */
export interface FacetContext {
  project: string | null;
}
const NO_CONTEXT: FacetContext = { project: null };

export const accessOf = (view: ViewItem): Access => (view.isPublic ? 'public' : 'restricted');

/** Dashboard (stored or declared widgets), time slider (`mx_t0`), custom style. */
export function featuresOf(view: ViewItem): Feature[] {
  const out: Feature[] = [];
  const declared = viewType(view.type).widgets?.(view).length ?? 0;
  if (declared > 0 || (view.dashboard?.widgets.length ?? 0) > 0) out.push('dashboard');
  if (hasTime(view.vector)) out.push('time');
  if (view.vector?.custom) out.push('custom');
  return out;
}

/** A view without a project (local file, temporary) belongs to the map in use. */
const originOf = (view: ViewItem, ctx: FacetContext): Origin =>
  view.projectId === null || ctx.project === null || view.projectId === ctx.project
    ? 'project'
    : 'external';

const valuesOf: {
  [K in FacetName]: (view: ViewItem, ctx: FacetContext) => readonly FacetValue<K>[];
} = {
  type: (view) => [view.type],
  feature: featuresOf,
  access: (view) => [accessOf(view)],
  // Edited from its own project only: shown elsewhere, it reads only (as its actions).
  edit: (view, ctx) => [
    view.editable && originOf(view, ctx) === 'project' ? 'editable' : 'readonly',
  ],
  origin: (view, ctx) => [originOf(view, ctx)],
};

const NAMES: readonly FacetName[] = ['type', 'feature', 'access', 'edit', 'origin'];

/** Whether `view` passes every facet but `skip`. */
export function matchesFacets(
  view: ViewItem,
  facets: Facets,
  skip?: FacetName,
  ctx: FacetContext = NO_CONTEXT,
): boolean {
  return NAMES.every((name) => {
    if (name === skip) return true;
    const picked = facets[name] as ReadonlySet<string>;
    return picked.size === 0 || valuesOf[name](view, ctx).some((v) => picked.has(v));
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

export type FacetCounts = { [K in FacetName]: Record<FacetValue<K> & string, number> };

const zeros = <V extends string>(values: readonly V[]) =>
  Object.fromEntries(values.map((v) => [v, 0])) as Record<V, number>;

export function facetCounts(
  views: readonly ViewItem[],
  facets: Facets,
  ctx: FacetContext = NO_CONTEXT,
): FacetCounts {
  const counts: FacetCounts = {
    type: zeros(ITEM_TYPES),
    feature: zeros(FEATURES),
    access: zeros(ACCESS),
    edit: zeros(EDIT),
    origin: zeros(ORIGIN),
  };
  for (const view of views) {
    for (const name of NAMES) {
      if (!matchesFacets(view, facets, name, ctx)) continue;
      const bucket = counts[name] as Record<string, number>;
      for (const value of valuesOf[name](view, ctx)) bucket[value] = (bucket[value] ?? 0) + 1;
    }
  }
  return counts;
}
