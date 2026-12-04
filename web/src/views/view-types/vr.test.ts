// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_COG_STYLE } from '../../map/cog-style';
import { decodeView } from '../decode';
import type { ViewItem } from '../types';
import type { DrawContext } from './contract';
import { can, vectorStyled, viewType } from '.';
import { vr } from './vr';

const view = (
  style: Record<string, unknown> = {},
  sourceExtra: Record<string, unknown> = {},
): ViewItem => {
  const v = decodeView({
    id: 'V2',
    versionId: '1',
    projectId: 'P',
    type: 'vr',
    data: {
      source: { type: 'cog', id: 'mx_c', ...sourceExtra },
      geometry: { extent: { lng1: 6, lat1: 46, lng2: 7.6, lat2: 47 } },
      style: {
        mode: 'band',
        band: 1,
        min: 0,
        max: 100,
        palette: 'viridis',
        opacity: 0.5,
        ...style,
      },
    },
  });
  if (!v) throw new Error('view');
  return v;
};

const tiles = (id: string) => `https://app.test/api/projects/P/views/${id}/tiles/{z}/{x}/{y}`;

function context() {
  const sources = new Map<string, unknown>();
  const map = {
    getSource: (id: string) => sources.get(id),
    addSource: vi.fn((id: string, spec: unknown) => sources.set(id, spec)),
    removeLayer: vi.fn(),
  };
  const added: unknown[] = [];
  const ctx = {
    map,
    source: 'mx-view-src:V2',
    tiles,
    color: '#123456',
    sprite: () => null,
    addLayers: (layers: readonly { id: string }[]) => {
      added.push(...layers);
      return layers.map((l) => l.id);
    },
    onLocalHidden: () => {},
  } as unknown as DrawContext;
  return { ctx, map, added };
}

describe('hosted raster views (vr)', () => {
  it('decodes its style; no vector payload', () => {
    const v = view();
    expect(v.cog).toMatchObject({ mode: 'continuous', palette: 'viridis', opacity: 0.5 });
    expect([v.vector, v.raster]).toEqual([null, null]);
    expect(vectorStyled('vr')).toBe(false);
    expect(viewType('vr').rasterStyle).toBe(true);
  });

  it('offers zoom and its style window; no table nor download', () => {
    const v = view();
    for (const c of ['zoom', 'editStyle', 'share', 'delete'] as const) expect(can(v, c)).toBe(true);
    for (const c of ['table', 'download', 'serverExtent', 'code'] as const)
      expect(can(v, c)).toBe(false);
  });

  it('draws cog:// tiles of its file, opacity as paint', () => {
    const { ctx, map, added } = context();
    vr.renderer?.add(view(), ctx);
    const source = map.addSource.mock.calls[0]?.[1] as { type: string; tiles: string[] };
    expect(source.type).toBe('raster');
    expect(source.tiles[0]).toMatch(
      /^cog:\/\/https%3A%2F%2Fapp\.test%2Fapi%2Fprojects%2FP%2Fviews%2FV2%2Ffile\//,
    );
    expect(source).toMatchObject({ tileSize: 256, bounds: [6, 46, 7.6, 47] });
    expect(added).toEqual([
      {
        id: 'mx-view:V2:raster',
        type: 'raster',
        source: 'mx-view-src:V2',
        paint: { 'raster-opacity': 0.5, 'raster-fade-duration': 0 },
      },
    ]);
    expect(vr.renderer?.add(view(), { ...ctx, tiles: null })).toBeNull();
  });

  it('another opacity redraws the layer; other colours, the tiles', () => {
    const before = view().cog;
    expect(vr.renderer?.update?.(before, view({ opacity: 0.9 }))).toBe('layers');
    expect(vr.renderer?.update?.(before, view({ palette: 'magma' }))).toBe('all');
  });

  it('shows a style preview over the stored one', () => {
    const v = view({}, { zoom: 11 });
    expect(v.cogMaxZoom).toBe(11);
    const next = vr.preview?.(v, { ...DEFAULT_COG_STYLE, ...v.cog, palette: 'magma' });
    expect(next?.cog?.palette).toBe('magma');
    expect(next?.cogMaxZoom).toBe(11);
  });

  it('passes native maxzoom to MapLibre and double-buffers colour updates without flashing', () => {
    const sources = new Map<string, unknown>();
    const layers = new Map<string, { paint?: Record<string, unknown> }>();
    const listeners = new Set<(e: { sourceId?: string; isSourceLoaded?: boolean }) => void>();
    const loaded = new Set<string>();
    const map = {
      getSource: (id: string) => sources.get(id),
      addSource: vi.fn((id: string, spec: unknown) => sources.set(id, spec)),
      removeSource: vi.fn((id: string) => sources.delete(id)),
      getLayer: (id: string) => layers.get(id),
      removeLayer: vi.fn((id: string) => layers.delete(id)),
      setPaintProperty: vi.fn((id: string, name: string, val: unknown) => {
        const l = layers.get(id);
        if (l) l.paint = { ...l.paint, [name]: val };
      }),
      getPaintProperty: (id: string, name: string) => layers.get(id)?.paint?.[name],
      on: vi.fn((_t: string, fn: (e: { sourceId?: string; isSourceLoaded?: boolean }) => void) =>
        listeners.add(fn),
      ),
      off: vi.fn((_t: string, fn: (e: { sourceId?: string; isSourceLoaded?: boolean }) => void) =>
        listeners.delete(fn),
      ),
      isSourceLoaded: (id: string) => loaded.has(id),
    };
    const ctx = {
      map,
      source: 'mx-view-src:V2',
      tiles,
      color: '#123456',
      sprite: () => null,
      addLayers: (list: readonly { id: string; paint?: Record<string, unknown> }[]) => {
        for (const l of list) layers.set(l.id, { paint: { ...l.paint } });
        return list.map((l) => l.id);
      },
      onLocalHidden: () => {},
    } as unknown as DrawContext;

    const v0 = view({}, { zoom: 9 });
    const drawn = vr.renderer?.add(v0, ctx);
    expect(drawn).not.toBeNull();
    expect(sources.get('mx-view-src:V2')).toMatchObject({ maxzoom: 9 });

    // Opacity change updates paint in place without recreating layers or sources.
    const vOpacity = view({ opacity: 0.8 }, { zoom: 9 });
    expect(vr.renderer?.update?.(v0.cog, vOpacity)).toBe('applied');
    expect(map.getPaintProperty('mx-view:V2:raster', 'raster-opacity')).toBe(0.8);

    // Colour change adds a staged source/layer while keeping the old one visible until loaded.
    const vMagma = view({ palette: 'magma', opacity: 0.8 }, { zoom: 9 });
    expect(vr.renderer?.update?.(vOpacity.cog, vMagma)).toBe('applied');
    expect(sources.has('mx-view-src:V2')).toBe(true);
    expect(sources.has('mx-view-src:V2:s1')).toBe(true);
    expect(map.getPaintProperty('mx-view:V2:s1:raster', 'raster-opacity')).toBe(0.001);

    // Once the staged source loads, it swaps in and removes the previous source/layer.
    loaded.add('mx-view-src:V2:s1');
    for (const fn of [...listeners]) fn({ sourceId: 'mx-view-src:V2:s1', isSourceLoaded: true });
    expect(sources.has('mx-view-src:V2')).toBe(false);
    expect(layers.has('mx-view:V2:raster')).toBe(false);
    expect(drawn?.layers).toEqual(['mx-view:V2:s1:raster']);
    expect(map.getPaintProperty('mx-view:V2:s1:raster', 'raster-opacity')).toBe(0.8);

    // Dispose cleans up the swapped source/layer cleanly.
    drawn?.dispose?.(false);
    expect(sources.size).toBe(0);
    expect(layers.size).toBe(0);
  });
});
