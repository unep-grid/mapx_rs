// SPDX-License-Identifier: GPL-3.0-or-later
// Local views (legacy `gj`): a file dropped on the map, kept in this browser.
// Its features are cut into vector tiles in a worker (local-views/tiles.ts),
// never parsed on the main thread, and drawn in one colour, with or
// without a project.
import type { LayerSpecification } from 'maplibre-gl';

import { LOCAL_TILE_LAYER, LOCAL_TILE_MAXZOOM, localTileUrl } from '../../local-views/tiles';
import type { GeometryFamily } from '../../local-views/types';
import { featureIdFilter } from '../filters';
import type { ViewRenderer, ViewTypeModule } from './contract';

/** Layer ids a local view may draw (the feature popup reads them). */
export const localLayerIds = (id: string): string[] =>
  ['point', 'line', 'fill', 'outline'].map((k) => `mx-view:${id}:${k}`);

/** Layers of a local view: its geometry family in one colour (legacy dropped files drew one colour too). */
export function localLayers(
  id: string,
  geometry: GeometryFamily,
  source: string,
  color: string,
): LayerSpecification[] {
  const p = `mx-view:${id}:`;
  const tiles = { source, 'source-layer': LOCAL_TILE_LAYER };
  switch (geometry) {
    case 'point':
      return [
        {
          id: `${p}point`,
          type: 'circle',
          ...tiles,
          paint: {
            'circle-color': color,
            'circle-radius': 5,
            'circle-stroke-width': 1,
            'circle-stroke-color': color,
            'circle-opacity': 0.8,
          },
        },
      ];
    case 'line':
      return [
        {
          id: `${p}line`,
          type: 'line',
          ...tiles,
          paint: { 'line-color': color, 'line-width': 2, 'line-opacity': 1 },
          layout: { 'line-join': 'round', 'line-cap': 'round' },
        },
      ];
    case 'polygon':
      return [
        {
          id: `${p}fill`,
          type: 'fill',
          ...tiles,
          paint: { 'fill-color': color, 'fill-opacity': 0.5 },
        },
        {
          id: `${p}outline`,
          type: 'line',
          ...tiles,
          paint: { 'line-color': color, 'line-width': 1, 'line-opacity': 1 },
        },
      ];
  }
}

const renderer: ViewRenderer = {
  local: true,
  specOf: (view) => view.local,
  add(view, ctx) {
    const local = view.local;
    if (!local) return null;
    if (!ctx.map.getSource(ctx.source))
      ctx.map.addSource(ctx.source, {
        type: 'vector',
        tiles: [localTileUrl(view.id)],
        minzoom: 0,
        maxzoom: LOCAL_TILE_MAXZOOM,
      });
    return {
      layers: ctx.addLayers(localLayers(view.id, local.geometry, ctx.source, ctx.color)),
      spec: local,
      // Its tiles' index is freed, unless it is drawn again at once.
      dispose: (keep) => {
        if (!keep) ctx.onLocalHidden(view.id);
      },
    };
  },
  filters: (_view, state) => {
    const byId = featureIdFilter(state.featureIds);
    return byId ? [byId] : [];
  },
};

export const gj: ViewTypeModule = {
  type: 'gj',
  decode: () => ({ vector: null, raster: null }),
  capabilities: () => new Set(['zoom', 'reset', 'upload', 'removeLocal']),
  renderer,
  vectorStyle: false,
};
