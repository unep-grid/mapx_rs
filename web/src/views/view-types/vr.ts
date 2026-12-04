// SPDX-License-Identifier: GPL-3.0-or-later
// Hosted raster views (`vr`, docs/hosted.md, "Rasters"): a COG of the
// object store, read in byte ranges through the API and coloured in a
// worker (`cog://`, map/cog-protocol.ts) by the view's style
// (map/cog-style.ts). Opacity updates the paint property in place; colouring
// changes swap in a double-buffered raster source once its tiles (re-coloured
// from the worker's raw-tile cache) finish loading, avoiding blank flashes.
import { type CogStyle, cogTileUrl, decodeCogStyle } from '../../map/cog-style';
import type { TileUrl, ViewLayerMap } from '../map-layers';
import type { Capability, DrawContext, ViewRenderer, ViewTypeModule } from './contract';
import { fileUrl } from './vp';

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const maxZoomOf = (source: Record<string, unknown>): number | null => {
  const z = source.zoom;
  return typeof z === 'number' && Number.isInteger(z) && z >= 0 && z <= 24 ? z : null;
};

/** The tile URL of a style without its opacity: the same tiles. */
const colouring = (s: CogStyle) => cogTileUrl('', { ...s, opacity: 1 });

interface PendingSwap {
  source: string;
  layer: string;
  cancel: () => void;
}

interface VrSession {
  map: ViewLayerMap;
  ctx: DrawContext;
  tiles: TileUrl;
  baseSource: string;
  baseLayer: string;
  activeSource: string;
  activeLayer: string;
  /** Mutable 1-element tuple shared with `ViewLayers` (`shown.layers`). */
  layers: string[];
  bounds?: [number, number, number, number];
  maxzoom?: number;
  style: CogStyle;
  seq: number;
  pending: PendingSwap | null;
}

const sessions = new Map<string, VrSession>();

function rasterSourceSpec(
  tiles: TileUrl,
  viewId: string,
  style: CogStyle,
  bounds?: [number, number, number, number],
  maxzoom?: number,
) {
  return {
    type: 'raster' as const,
    tiles: [cogTileUrl(fileUrl(tiles, viewId), style)],
    tileSize: 256,
    ...(bounds ? { bounds } : {}),
    ...(maxzoom !== undefined ? { maxzoom } : {}),
  };
}

interface SwapMap {
  on(
    type: 'sourcedata',
    listener: (e: { sourceId?: string; isSourceLoaded?: boolean }) => void,
  ): unknown;
  off(
    type: 'sourcedata',
    listener: (e: { sourceId?: string; isSourceLoaded?: boolean }) => void,
  ): unknown;
  isSourceLoaded(id: string): boolean;
}

function asSwapMap(map: ViewLayerMap): SwapMap | null {
  const m = map as unknown as Partial<SwapMap>;
  return typeof m.on === 'function' &&
    typeof m.off === 'function' &&
    typeof m.isSourceLoaded === 'function'
    ? (m as SwapMap)
    : null;
}

function removeLayerAndSource(ctx: DrawContext, layer: string, source: string) {
  try {
    if (ctx.removeLayer) ctx.removeLayer(layer);
    else if (ctx.map.getLayer?.(layer)) ctx.map.removeLayer(layer);
    if (ctx.map.getSource(source)) ctx.map.removeSource(source);
  } catch {
    // Map may already be torn down on unmount.
  }
}

function cancelPending(session: VrSession) {
  if (!session.pending) return;
  const p = session.pending;
  session.pending = null;
  try {
    p.cancel();
  } catch {
    // Map may already be torn down on unmount.
  }
  removeLayerAndSource(session.ctx, p.layer, p.source);
}

function applyOpacity(session: VrSession, layer: string, value: number) {
  if (session.ctx.setBaseOpacity) session.ctx.setBaseOpacity(layer, value);
  else if (session.map.getLayer?.(layer)) {
    session.map.setPaintProperty(layer, 'raster-opacity', value);
  }
}

function startSwap(viewId: string, session: VrSession, next: CogStyle): boolean {
  const { map } = session;
  const swapMap = asSwapMap(map);
  if (!swapMap) return false;
  cancelPending(session);
  session.style = next;
  session.seq += 1;
  const nextSource = `${session.baseSource}:s${session.seq}`;
  const nextLayer = `mx-view:${viewId}:s${session.seq}:raster`;
  map.addSource(
    nextSource,
    rasterSourceSpec(session.tiles, viewId, next, session.bounds, session.maxzoom),
  );
  // Register with base opacity in ViewLayers, then hide at 0.001 (still loads tiles)
  // directly beneath the active layer until the re-coloured tiles are ready.
  const added = session.ctx.addLayers(
    [
      {
        id: nextLayer,
        type: 'raster',
        source: nextSource,
        paint: { 'raster-opacity': next.opacity, 'raster-fade-duration': 0 },
      },
    ],
    session.activeLayer,
  );
  if (added.length === 0) {
    if (map.getSource(nextSource)) map.removeSource(nextSource);
    return false;
  }
  map.setPaintProperty(nextLayer, 'raster-opacity', 0.001);

  const commit = () => {
    if (session.pending?.source !== nextSource) return;
    const p = session.pending;
    session.pending = null;
    p.cancel();
    // Read latest opacity from session.style in case opacity changed while tiles were loading.
    applyOpacity(session, nextLayer, session.style.opacity);
    const oldLayer = session.activeLayer;
    const oldSource = session.activeSource;
    session.activeLayer = nextLayer;
    session.activeSource = nextSource;
    session.layers[0] = nextLayer;
    removeLayerAndSource(session.ctx, oldLayer, oldSource);
  };

  const onSourceData = (e: { sourceId?: string; isSourceLoaded?: boolean }) => {
    if (e.sourceId === nextSource && (e.isSourceLoaded || swapMap.isSourceLoaded(nextSource))) {
      commit();
    }
  };

  swapMap.on('sourcedata', onSourceData);
  session.pending = {
    source: nextSource,
    layer: nextLayer,
    cancel: () => swapMap.off('sourcedata', onSourceData),
  };

  if (swapMap.isSourceLoaded(nextSource)) commit();
  return true;
}

const renderer: ViewRenderer = {
  specOf: (view) => view.cog ?? null,
  add(view, ctx) {
    const style = view.cog;
    if (!style || !ctx.tiles) return null;
    const prev = sessions.get(view.id);
    if (prev) {
      cancelPending(prev);
      if (prev.activeSource !== prev.baseSource) {
        removeLayerAndSource(prev.ctx, prev.activeLayer, prev.activeSource);
      }
      sessions.delete(view.id);
    }
    const e = view.extent;
    const bounds: [number, number, number, number] | undefined = e
      ? [e.lng1, e.lat1, e.lng2, e.lat2]
      : undefined;
    const maxzoom = view.cogMaxZoom ?? undefined;
    if (!ctx.map.getSource(ctx.source)) {
      ctx.map.addSource(ctx.source, rasterSourceSpec(ctx.tiles, view.id, style, bounds, maxzoom));
    }
    const layerId = `mx-view:${view.id}:raster`;
    const layer = {
      id: layerId,
      type: 'raster' as const,
      source: ctx.source,
      paint: { 'raster-opacity': style.opacity, 'raster-fade-duration': 0 },
    };
    const layers = ctx.addLayers([layer]);
    const session: VrSession = {
      map: ctx.map,
      ctx,
      tiles: ctx.tiles,
      baseSource: ctx.source,
      baseLayer: layerId,
      activeSource: ctx.source,
      activeLayer: layerId,
      layers,
      bounds,
      maxzoom,
      style,
      seq: 0,
      pending: null,
    };
    sessions.set(view.id, session);
    return {
      layers,
      spec: style,
      dispose() {
        if (sessions.get(view.id) !== session) return;
        sessions.delete(view.id);
        cancelPending(session);
        if (session.activeSource !== session.baseSource) {
          removeLayerAndSource(session.ctx, session.activeLayer, session.activeSource);
        }
      },
    };
  },
  update(prev, view) {
    const next = view.cog;
    if (!next) return 'keep';
    const before = prev as CogStyle | null;
    const session = sessions.get(view.id);
    if (before && colouring(before) === colouring(next)) {
      if (
        session &&
        typeof session.map.setPaintProperty === 'function' &&
        session.map.getLayer?.(session.activeLayer)
      ) {
        session.style = next;
        applyOpacity(session, session.activeLayer, next.opacity);
        return 'applied';
      }
      return 'layers';
    }
    if (session && startSwap(view.id, session, next)) return 'applied';
    return 'all';
  },
};

export const vr: ViewTypeModule = {
  type: 'vr',
  decode(data) {
    const source = isObject(data.source) ? data.source : {};
    const hosted = typeof source.id === 'string' && source.id !== '';
    return {
      vector: null,
      raster: null,
      cog: hosted ? decodeCogStyle(data) : null,
      cogMaxZoom: hosted ? maxZoomOf(source) : null,
    };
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
