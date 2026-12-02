// SPDX-License-Identifier: GPL-3.0-or-later
// Hosted raster views (`vr`, docs/hosted.md, "Rasters"): a COG of the
// object store, read in byte ranges through the API and coloured in a
// worker (`cog://`, map/cog-protocol.ts) by the view's style
// (map/cog-style.ts). The opacity is a paint property: changing it keeps
// the tiles; any other change of style makes new ones.
import { type CogStyle, cogTileUrl, decodeCogStyle } from '../../map/cog-style';
import type { Capability, ViewRenderer, ViewTypeModule } from './contract';
import { fileUrl } from './vp';

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The tile URL of a style without its opacity: the same tiles. */
const colouring = (s: CogStyle) => cogTileUrl('', { ...s, opacity: 1 });

const renderer: ViewRenderer = {
  specOf: (view) => view.cog ?? null,
  add(view, ctx) {
    const style = view.cog;
    if (!style || !ctx.tiles) return null;
    if (!ctx.map.getSource(ctx.source)) {
      const e = view.extent;
      ctx.map.addSource(ctx.source, {
        type: 'raster',
        tiles: [cogTileUrl(fileUrl(ctx.tiles, view.id), style)],
        tileSize: 256,
        ...(e ? { bounds: [e.lng1, e.lat1, e.lng2, e.lat2] } : {}),
      });
    }
    const layer = {
      id: `mx-view:${view.id}:raster`,
      type: 'raster' as const,
      source: ctx.source,
      paint: { 'raster-opacity': style.opacity, 'raster-fade-duration': 0 },
    };
    return { layers: ctx.addLayers([layer]), spec: style };
  },
  update(prev, view) {
    const next = view.cog;
    if (!next) return 'keep';
    const before = prev as CogStyle | null;
    return before && colouring(before) === colouring(next) ? 'layers' : 'all';
  },
};

export const vr: ViewTypeModule = {
  type: 'vr',
  decode(data) {
    const source = isObject(data.source) ? data.source : {};
    const hosted = typeof source.id === 'string' && source.id !== '';
    return { vector: null, raster: null, cog: hosted ? decodeCogStyle(data) : null };
  },
  capabilities(view) {
    const caps: Capability[] = ['reset', 'settings', 'edit', 'dashboard', 'delete', 'share'];
    if (view.extent) caps.push('zoom');
    if (view.cog) caps.push('editStyle');
    return new Set(caps);
  },
  renderer,
  vectorStyle: false,
  rasterStyle: true,
  preview: (view, preview) => ({ ...view, cog: preview as CogStyle }),
};
