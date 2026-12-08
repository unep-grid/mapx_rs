// SPDX-License-Identifier: GPL-3.0-or-later
// Query active map layers (vt, vp, gj, placeholder) around a clicked screen
// point with a small pixel margin, returning deduplicated feature rows per view.
import type { MaplibreMap } from '@/map/context';
import { viewLayerIds } from '@/views/map-layers';
import { localLayerIds } from '@/views/view-types/gj';

export type Point = readonly [x: number, y: number];

/** Default click tolerance around the cursor in screen pixels (±5 px). */
export const CLICK_PIXEL_MARGIN = 5;

export interface InspectedFeature {
  /** Stable unique row key inside its view block. */
  key: string;
  /** MapLibre feature id (PostGIS gid for vt, generated id for gj), or null when absent. */
  featureId: string | number | null;
  /** Feature attribute key/value map. */
  properties: Record<string, unknown>;
}

export interface InspectedViewBlock {
  viewId: string;
  title: string;
  /** View type (`vt`, `vp`, `gj`, `rt`, ...). */
  viewType: string;
  /** Features found at the clicked point. */
  features: readonly InspectedFeature[];
  /** Whether row checkboxes can filter features on the map (`vt`, `vp`, `gj` with feature ids). */
  filterable: boolean;
  /** True while an async WMS GetFeatureInfo request is in flight. */
  loading?: boolean;
  /** Optional notice (e.g. WMS GetFeatureInfo blocked or unavailable). */
  notice?: string;
}

export type InspectMap = Pick<MaplibreMap, 'getLayer' | 'queryRenderedFeatures'> & {
  getStyle?: () => { layers?: readonly { id: string; type?: string }[] } | undefined;
};

/**
 * Returns all interactive (non-raster) MapLibre layer ids currently on the map
 * for `viewId`: vector/hosted layers (`mx-view:<id>:*`), local layers (`gj`),
 * or the dev placeholder fill (`mx-view-fill:<id>`).
 */
export function viewQueryLayerIds(
  map: InspectMap,
  viewId: string,
): {
  layers: string[];
  placeholderLayer: string | null;
} {
  const prefix = `mx-view:${viewId}:`;
  const styleLayers = map.getStyle?.()?.layers;
  if (styleLayers) {
    const matched = styleLayers
      .filter((l) => l.id.startsWith(prefix) && l.type !== 'raster' && !l.id.endsWith(':raster'))
      .map((l) => l.id)
      .filter((id) => Boolean(map.getLayer(id)));
    if (matched.length > 0) return { layers: matched, placeholderLayer: null };
    const fill = viewLayerIds(viewId)[0];
    if (map.getLayer(fill) && styleLayers.some((l) => l.id === fill)) {
      return { layers: [fill], placeholderLayer: fill };
    }
    return { layers: [], placeholderLayer: null };
  }

  // Fallback when getStyle() is absent (e.g. unit test doubles): check local layers then placeholder.
  const local = localLayerIds(viewId).filter((l) => Boolean(map.getLayer(l)));
  if (local.length > 0) return { layers: local, placeholderLayer: null };

  const fill = viewLayerIds(viewId)[0];
  if (map.getLayer(fill)) return { layers: [fill], placeholderLayer: fill };

  return { layers: [], placeholderLayer: null };
}

/** Removes internal placeholder `id` when inspecting a dev placeholder polygon. */
function cleanProperties(
  properties: Record<string, unknown> | null | undefined,
  stripInternalId: boolean,
): Record<string, unknown> {
  if (!properties) return {};
  if (!stripInternalId) return { ...properties };
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(properties)) {
    if (k !== 'id') out[k] = v;
  }
  return out;
}

/**
 * Queries rendered vector/local features for `viewId` within `±margin` pixels
 * of `point`, deduplicating hits across sub-layers (fill + outline + labels).
 */
export function inspectViewVectorAtPoint(
  map: InspectMap,
  point: Point,
  viewId: string,
  margin = CLICK_PIXEL_MARGIN,
): InspectedFeature[] {
  const { layers, placeholderLayer } = viewQueryLayerIds(map, viewId);
  if (layers.length === 0) return [];

  const bbox: [[number, number], [number, number]] = [
    [point[0] - margin, point[1] - margin],
    [point[0] + margin, point[1] + margin],
  ];

  const rawHits = map.queryRenderedFeatures(bbox, { layers });
  const seen = new Set<string>();
  const out: InspectedFeature[] = [];

  for (const hit of rawHits) {
    const isPlaceholder = placeholderLayer !== null && hit.layer?.id === placeholderLayer;
    const props = cleanProperties(
      hit.properties as Record<string, unknown> | undefined,
      isPlaceholder,
    );
    const rawId =
      !isPlaceholder && (typeof hit.id === 'number' || typeof hit.id === 'string')
        ? hit.id
        : !isPlaceholder && (typeof props.gid === 'number' || typeof props.gid === 'string')
          ? props.gid
          : null;

    const dedupKey = rawId !== null ? `id:${String(rawId)}` : `props:${JSON.stringify(props)}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    out.push({
      key: rawId !== null ? String(rawId) : `row-${out.length}`,
      featureId: rawId,
      properties: props,
    });
  }

  return out;
}

/** Distinct attribute column names across all features, preserving first-seen order. */
export function featureColumnNames(features: readonly InspectedFeature[]): string[] {
  const names = new Set<string>();
  for (const f of features) {
    for (const k of Object.keys(f.properties)) {
      names.add(k);
    }
  }
  return [...names];
}
