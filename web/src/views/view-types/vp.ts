// SPDX-License-Identifier: GPL-3.0-or-later
// PMTiles views (`vp`, docs/hosted.md, "Views"): an archive hosted in the
// object store, read in byte ranges through the API
// (`/api/projects/{p}/views/{v}/file`) by the `pmtiles://` protocol of the
// map (mapx-style/protocol.ts). A vector archive draws one of its layers
// (`data.source.layer`) with the style of vector views (map/vector-style.ts);
// a raster archive draws its tiles.
import { decodeVector, vectorLayers, type VectorSpec } from '../../map/vector-style';
import { filterExpressions } from '../filters';
import type { TileUrl } from '../map-layers';
import type { HostedSpec } from '../types';
import type { Capability, ViewRenderer, ViewTypeModule } from './contract';

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The URL of the file of a view, next to its tiles in the open project. */
export const fileUrl = (tiles: TileUrl, view: string): string =>
  tiles(view).replace(/\/tiles\/\{z\}\/\{x\}\/\{y\}$/, '/file');

function decodeHosted(data: Record<string, unknown>): HostedSpec | null {
  const source = isObject(data.source) ? data.source : null;
  if (!source || typeof source.id !== 'string' || !source.id) return null;
  return {
    tileType: typeof source.tileType === 'string' ? source.tileType : 'mvt',
    layer: typeof source.layer === 'string' && source.layer ? source.layer : null,
  };
}

const isVector = (h: HostedSpec | null | undefined): boolean => h?.tileType === 'mvt';

const renderer: ViewRenderer = {
  specOf: (view) => view.vector ?? view.hosted ?? null,
  add(view, ctx) {
    const hosted = view.hosted;
    if (!hosted || !ctx.tiles) return null;
    const url = `pmtiles://${fileUrl(ctx.tiles, view.id)}`;
    if (!isVector(hosted)) {
      if (!ctx.map.getSource(ctx.source))
        ctx.map.addSource(ctx.source, { type: 'raster', url, tileSize: 256 });
      const layer = {
        id: `mx-view:${view.id}:raster`,
        type: 'raster' as const,
        source: ctx.source,
      };
      return { layers: ctx.addLayers([layer]), spec: hosted };
    }
    const spec = view.vector;
    if (!spec) return null;
    if (!ctx.map.getSource(ctx.source)) ctx.map.addSource(ctx.source, { type: 'vector', url });
    const style = {
      source: ctx.source,
      sourceLayer: spec.source,
      prefix: `mx-view:${view.id}:`,
      sprite: ctx.sprite,
      fallbackColor: ctx.color,
    };
    const { layers } = vectorLayers(spec, style);
    const added = ctx.addLayers(layers);
    // A custom style MapLibre refuses: the rules instead.
    if (spec.custom && added.length < layers.length) {
      for (const id of added) ctx.map.removeLayer(id);
      return { layers: ctx.addLayers(vectorLayers({ ...spec, custom: null }, style).layers), spec };
    }
    return { layers: added, spec };
  },
  update(prev, view) {
    const next = view.vector;
    if (!next) return 'keep';
    // Another layer of the archive: drawn again from its source.
    const before = prev as VectorSpec | null;
    return before?.source === next.source ? 'layers' : 'all';
  },
  filters: (view, state) => (view.vector ? filterExpressions(view.vector, state) : []),
  usesSprites: (view) => view.vector?.rules.some((r) => r.sprite) ?? false,
};

export const vp: ViewTypeModule = {
  type: 'vp',
  decode(data) {
    const hosted = decodeHosted(data);
    return { vector: isVector(hosted) ? decodeVector(data) : null, raster: null, hosted };
  },
  capabilities(view) {
    const caps: Capability[] = ['reset', 'settings', 'edit', 'dashboard', 'delete', 'share'];
    if (view.extent) caps.push('zoom', 'zoomVisible');
    // As vector views: a layer of unknown geometry is drawn as points, not styled.
    if (view.vector?.geometryKnown) caps.push('editStyle');
    return new Set(caps);
  },
  notDrawn: (view) => (isVector(view.hosted) && !view.vector ? 'app_view_hosted_no_layer' : null),
  renderer,
  vectorStyle: true,
  preview: (view, preview) => ({ ...view, vector: preview as VectorSpec }),
};
