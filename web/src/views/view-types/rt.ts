// SPDX-License-Identifier: GPL-3.0-or-later
// Raster views (`rt`): external tiles, WMS or WMTS (map/raster.ts). A view
// that needs the legacy mirror proxy is not drawn yet.
import { decodeRaster, rasterLayer, rasterSource } from '../../map/raster';
import type { Capability, ViewRenderer, ViewTypeModule } from './contract';

const renderer: ViewRenderer = {
  specOf: (view) => view.raster,
  add(view, ctx) {
    const spec = view.raster;
    if (!spec || spec.mirror || !ctx.tiles) return null;
    if (!ctx.map.getSource(ctx.source)) ctx.map.addSource(ctx.source, rasterSource(spec));
    return { layers: ctx.addLayers([rasterLayer(`mx-view:${view.id}:raster`, ctx.source)]), spec };
  },
};

/** Legacy `isUrlValidWms`: a URL whose `service` parameter names WMS. */
export function isWmsUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    return /wms/i.test(new URL(url.replace(/\{[^}]*\}/g, '0')).searchParams.get('service') ?? '');
  } catch {
    return false;
  }
}

export const rt: ViewTypeModule = {
  type: 'rt',
  decode: (data) => ({ vector: null, raster: decodeRaster(data) }),
  capabilities(view) {
    const caps: Capability[] = [
      'reset',
      'settings',
      'download',
      'edit',
      'dashboard',
      'delete',
      'share',
      'serverExtent',
    ];
    if (isWmsUrl(view.raster?.tiles[0])) caps.push('zoom');
    return new Set(caps);
  },
  notDrawn: (view) => (view.raster?.mirror ? 'app_view_mirror_later' : null),
  renderer,
  vectorStyle: false,
};
