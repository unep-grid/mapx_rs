// SPDX-License-Identifier: GPL-3.0-or-later
// What the feature popup shows at a map point: one block per active view.
import type { PopupBlock } from '@/components/feature-popup';
import type { MaplibreMap } from '@/map/context';
import { viewLayerIds } from '@/views/map-layers';
import { localLayerIds } from '@/views/view-types/gj';

export type Point = readonly [x: number, y: number];

/** Attributes of a feature, without the internal view id of the placeholder layers (`placeholder`). */
export function attributes(
  properties: Record<string, unknown> | null | undefined,
  placeholder = true,
): [string, string][] {
  return Object.entries(properties ?? {})
    .filter(([k]) => !placeholder || k !== 'id')
    .map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]);
}

export function inspect(
  map: Pick<MaplibreMap, 'getLayer' | 'queryRenderedFeatures'>,
  point: Point,
  ids: readonly string[],
  titles: ReadonlyMap<string, string>,
): PopupBlock[] {
  return ids.map((id) => {
    // A placeholder fill, or the layers of a local view: the first layer hit (a polygon's fill, not again its outline).
    const fill = viewLayerIds(id)[0];
    const layers = [fill, ...localLayerIds(id)].filter((l) => map.getLayer(l));
    let hits: ReturnType<typeof map.queryRenderedFeatures> = [];
    let hitLayer = fill;
    for (const layer of layers) {
      hits = map.queryRenderedFeatures([point[0], point[1]], { layers: [layer] });
      hitLayer = layer;
      if (hits.length > 0) break;
    }
    // A local view's own `id` attribute is data, not the placeholder's view id.
    return {
      id,
      title: titles.get(id) ?? id,
      attributes: hits.flatMap((f) => attributes(f.properties, hitLayer === fill)),
    };
  });
}
