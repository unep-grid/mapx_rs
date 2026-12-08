// SPDX-License-Identifier: GPL-3.0-or-later
// Filters and opacity of an active view (docs/views.md, "Filters"), as the
// legacy view settings: legend classes, values of a text attribute, a
// numeric range, a time range (`mx_t0` / `mx_t1`), and transparency. Each
// filter is a MapLibre expression added (`all`) to the layer's own filter.
import type { ExpressionSpecification, FilterSpecification } from 'maplibre-gl';

import {
  attributeOf,
  hasAttribute,
  nullClassFilter,
  vectorLegend,
  type VectorSpec,
} from '../map/vector-style';

export interface ViewFilterState {
  /** Legend classes shown (indices in the legend); none: all. */
  legend: readonly number[];
  /** Values of the attribute shown, as text; none: all. */
  values: readonly string[];
  /** Range of a numeric attribute; null: all. */
  numeric: readonly [number, number] | null;
  /** Range of `mx_t0` / `mx_t1`, as stored (seconds); null: all. */
  time: readonly [number, number] | null;
  /** Feature ids selected from map click inspection; empty: all. */
  featureIds: readonly (string | number)[];
  /** 0 (hidden) to 1. */
  opacity: number;
}

export const NO_FILTER: ViewFilterState = {
  legend: [],
  values: [],
  numeric: null,
  time: null,
  featureIds: [],
  opacity: 1,
};

export const isFiltered = (s: ViewFilterState): boolean =>
  s.legend.length > 0 ||
  s.values.length > 0 ||
  s.numeric !== null ||
  s.time !== null ||
  s.featureIds.length > 0;

/** MapLibre filter matching a set of clicked feature ids, or null when empty. */
export function featureIdFilter(ids: readonly (string | number)[]): FilterSpecification | null {
  if (ids.length === 0) return null;
  return ['in', ['id'], ['literal', [...ids]]] as FilterSpecification;
}

/** Legacy types offering a search by values, and a numeric range. */
const SEARCH_TYPES = new Set(['string', 'array', 'ARRAY', 'character varying', 'boolean']);
const NUMERIC_TYPES = new Set(['number', 'double precision', 'integer', 'bigint']);

/** The filter tools a vector view offers (legacy `elViewListFilters`). */
/** Whether the time filter applies: a styled attribute and `mx_t0` in the tiles. */
export const hasTime = (spec: VectorSpec | null): boolean =>
  Boolean(spec?.attribute) && (spec?.names.includes('mx_t0') ?? false);

export function filterTools(spec: VectorSpec | null): {
  legend: boolean;
  values: boolean;
  numeric: boolean;
  time: boolean;
} {
  const type = spec?.attributeType ?? '';
  const attribute = Boolean(spec?.attribute);
  return {
    legend: spec !== null && vectorLegend(spec).length > 0,
    values: attribute && SEARCH_TYPES.has(type),
    numeric: attribute && NUMERIC_TYPES.has(type),
    time: hasTime(spec),
  };
}

/** The expressions to add to every layer of the view; empty when nothing is filtered. */
export function filterExpressions(spec: VectorSpec, state: ViewFilterState): FilterSpecification[] {
  const out: FilterSpecification[] = [];
  const attribute = spec.attribute;
  if (state.legend.length > 0) {
    const legend = vectorLegend(spec);
    const chosen = state.legend.flatMap((i) => (legend[i] ? [legend[i].filter] : []));
    if (chosen.length > 0) out.push(['any', ...chosen] as FilterSpecification);
  }
  if (attribute && state.values.length > 0) {
    out.push([
      'any',
      ...state.values.map((v) => ['==', ['to-string', attributeOf(attribute)], v]),
    ] as FilterSpecification);
  }
  if (attribute && state.numeric) {
    const [from, to] = state.numeric;
    const value = attributeOf(attribute);
    const inRange: FilterSpecification = [
      'all',
      hasAttribute(attribute),
      ['any', ['!=', ['typeof', value], 'number'], ['all', ['>=', value, from], ['<=', value, to]]],
    ] as FilterSpecification;
    // The null class stays on the map (legacy `_null_filter`).
    const nulls = nullClassFilter(spec);
    out.push(
      nulls
        ? (['any', inRange, nulls] as FilterSpecification)
        : (['any', inRange] as FilterSpecification),
    );
  }
  if (state.time) {
    out.push(timeFilter(spec, state.time));
  }
  const byId = featureIdFilter(state.featureIds);
  if (byId) out.push(byId);
  return out;
}

/** Legacy `viewSetTimeFilter`: with both bounds, periods that overlap the range; with a start only, starts in it. */
function timeFilter(spec: VectorSpec, [from, to]: readonly [number, number]): FilterSpecification {
  const t0: ExpressionSpecification = ['get', 'mx_t0'];
  const t1: ExpressionSpecification = ['get', 'mx_t1'];
  const hasT1 = spec.names.includes('mx_t1');
  const range: ExpressionSpecification[] = hasT1
    ? [
        ['<=', t0, to],
        ['>=', t1, from],
      ]
    : [
        ['>=', t0, from],
        ['<=', t0, to],
      ];
  // Features whose time is text are kept, as legacy.
  return [
    'any',
    ['==', ['typeof', t0], 'string'],
    ['==', ['typeof', t1], 'string'],
    ['all', ...range],
  ] as FilterSpecification;
}
