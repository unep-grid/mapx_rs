// SPDX-License-Identifier: GPL-3.0-or-later
// What the feature popup shows at a map point: one block per active view.
import type { PopupBlock } from '@/components/feature-popup';
import type { MaplibreMap } from '@/map/context';
import { viewLayerIds } from '@/views/map-layers';

export type Point = readonly [x: number, y: number];

/** Attributes of a feature, without the internal view id of the placeholder layers. */
export function attributes(properties: Record<string, unknown> | null | undefined): [string, string][] {
  return Object.entries(properties ?? {})
    .filter(([k]) => k !== 'id')
    .map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]);
}

export function inspect(map: Pick<MaplibreMap, 'getLayer' | 'queryRenderedFeatures'>, point: Point, ids: readonly string[], titles: ReadonlyMap<string, string>): PopupBlock[] {
  return ids.map((id) => {
    const [fill] = viewLayerIds(id);
    const hits = map.getLayer(fill) ? map.queryRenderedFeatures([point[0], point[1]], { layers: [fill] }) : [];
    return { id, title: titles.get(id) ?? id, attributes: hits.flatMap((f) => attributes(f.properties)) };
  });
}
