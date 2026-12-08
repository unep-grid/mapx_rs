// SPDX-License-Identifier: GPL-3.0-or-later
// Zartigl views (`vz`, docs/views.md, "Zartigl views"): a layer of the
// zartigl catalog (Zarr fields, GeoVideo archives) drawn by `@fxi/zartigl`
// as a custom WebGL layer under the next view. The engine lives in a handle
// (zartigl/runtime.ts) opened with the view and closed when it goes; the
// widget (time, depth, a point's values) acts through it. A new style (its window's
// preview, a save) goes to the engine drawn; other settings open a new one.
import type { ZartiglUpdate } from '@fxi/zartigl';
import type { Map as MaplibreMap } from 'maplibre-gl';

import { closeZartigl, layerIdOf, openZartigl, zartiglRegistry } from '../../zartigl/runtime';
import { decodeZartigl, type ZartiglSpec } from '../../zartigl/spec';
import type { Capability, ViewRenderer, ViewTypeModule } from './contract';

/** Widget kind of the zartigl views (dashboard/registry.ts): one card per view. */
export const ZARTIGL_WIDGETS = { cube: 'zartigl-cube' } as const;

/** A spec without its style, to compare. */
const sansStyle = (s: ZartiglSpec) => JSON.stringify({ ...s, style: null });

const renderer: ViewRenderer = {
  specOf: (view) => view.zartigl ?? null,
  add(view, ctx) {
    const spec = view.zartigl;
    if (!spec) return null;
    // The map itself: the engine adds its custom layer and re-attaches it after a style change.
    const map = ctx.map as unknown as MaplibreMap;
    const handle = openZartigl(view.id, { map, before: ctx.before, spec, placed: ctx.placed });
    const id = layerIdOf(view.id);
    return {
      // The engine's layer, then the WMTS raster it may put right above it.
      layers: [id, `${id}-wmts`],
      spec,
      dispose: () => closeZartigl(handle),
    };
  },
  // A new style (its window's preview, a save) goes to the engine drawn; anything else opens a new one.
  update(prev, view) {
    const next = view.zartigl;
    const before = prev as ZartiglSpec | null;
    if (!next || !before || sansStyle(before) !== sansStyle(next)) return 'all';
    const handle = zartiglRegistry.get(view.id);
    if (!handle) return 'all';
    void handle.update({ style: next.style as ZartiglUpdate['style'] });
    return 'applied';
  },
};

export const vz: ViewTypeModule = {
  type: 'vz',
  decode: (data) => ({ vector: null, raster: null, zartigl: decodeZartigl(data) }),
  capabilities(view) {
    const caps: Capability[] = ['reset', 'edit', 'delete', 'share'];
    if (view.zartigl) caps.push('dashboard', 'editStyle');
    return new Set(caps);
  },
  notDrawn: (view) => (view.zartigl ? null : 'app_zartigl_no_layer'),
  renderer,
  vectorStyle: false,
  zartiglStyle: true,
  preview: (view, preview) => ({ ...view, zartigl: preview as ZartiglSpec }),
  widgets: (view) =>
    view.zartigl
      ? [{ key: 'cube', kind: ZARTIGL_WIDGETS.cube, width: 'full', height: 'auto', opens: true }]
      : [],
};
