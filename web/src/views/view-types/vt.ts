// SPDX-License-Identifier: GPL-3.0-or-later
// Vector tile views (`vt`): PostGIS tiles of the open project drawn with the
// legacy style (map/vector-style.ts), filtered by the card (filters.ts).
import { decodeVector, vectorLayers, type VectorSpec } from '../../map/vector-style';
import { filterExpressions } from '../filters';
import type { Capability, ViewRenderer, ViewTypeModule } from './contract';

const renderer: ViewRenderer = {
  specOf: (view) => view.vector,
  add(view, ctx) {
    const spec = view.vector;
    if (!spec || !ctx.tiles) return null;
    const style = {
      source: ctx.source,
      sourceLayer: view.id,
      prefix: `mx-view:${view.id}:`,
      sprite: ctx.sprite,
      fallbackColor: ctx.color,
    };
    if (!ctx.map.getSource(ctx.source))
      ctx.map.addSource(ctx.source, {
        type: 'vector',
        tiles: [ctx.tiles(view.id)],
        minzoom: 0,
        maxzoom: 22,
      });
    const { layers } = vectorLayers(spec, style);
    const added = ctx.addLayers(layers);
    // A custom style MapLibre refuses (imported data): the rules instead.
    if (spec.custom && added.length < layers.length) {
      for (const id of added) ctx.map.removeLayer(id);
      const fallback = vectorLayers({ ...spec, custom: null }, style).layers;
      return { layers: ctx.addLayers(fallback), spec };
    }
    return { layers: added, spec };
  },
  update(prev, view) {
    const before = prev as VectorSpec | null;
    const next = view.vector;
    // No usable payload now: what is drawn stays.
    if (next === null) return 'keep';
    // Other columns or table: other tiles, so the source goes too.
    const sameTiles =
      before !== null &&
      before.source === next.source &&
      before.attribute === next.attribute &&
      before.names.join('\n') === next.names.join('\n');
    return sameTiles ? 'layers' : 'all';
  },
  filters: (view, state) => (view.vector ? filterExpressions(view.vector, state) : []),
  usesSprites: (view) => view.vector?.rules.some((r) => r.sprite) ?? false,
};

export const vt: ViewTypeModule = {
  type: 'vt',
  decode: (data) => ({ vector: decodeVector(data), raster: null }),
  capabilities(view) {
    const attr = Boolean(view.vector?.attribute);
    const geom = attr && Boolean(view.vector?.geometryKnown);
    const caps: Capability[] = ['reset', 'settings', 'edit', 'dashboard', 'delete', 'share'];
    caps.push('serverExtent');
    if (geom) caps.push('zoom', 'zoomVisible', 'editStyle');
    if (attr) caps.push('download', 'code', 'table');
    return new Set(caps);
  },
  renderer,
  vectorStyle: true,
  preview: (view, preview) => ({ ...view, vector: preview as VectorSpec }),
};
