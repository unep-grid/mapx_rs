// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';

import { decodeView } from '../decode';
import type { ViewItem } from '../types';
import type { DrawContext } from './contract';
import { can, vectorStyled } from '.';
import { fileUrl, vp } from './vp';

const view = (data: Record<string, unknown>): ViewItem => {
  const v = decodeView({ id: 'V1', versionId: '1', projectId: 'P', type: 'vp', data });
  if (!v) throw new Error('view');
  return v;
};

const vector = (more: Record<string, unknown> = {}) =>
  view({
    source: { type: 'pmtiles', id: 'mx_s', layer: 'tiny', tileType: 'mvt' },
    geometry: { type: 'point', extent: { lng1: 6, lat1: 46, lng2: 7.6, lat2: 47 } },
    ...more,
  });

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
    source: 'mx-view-src:V1',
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

describe('PMTiles views (vp)', () => {
  it('decodes a vector archive as a vector style on its layer', () => {
    const v = vector({ attribute: { name: 'value', type: 'number' } });
    expect(v.vector?.source).toBe('tiny');
    expect(v.vector?.attribute).toBe('value');
    expect(v.vector?.numeric).toBe(true);
    expect(v.hosted).toEqual({ tileType: 'mvt', layer: 'tiny' });
    expect(v.raster).toBeNull();
  });

  it('decodes a raster archive without a vector style', () => {
    const v = view({ source: { type: 'pmtiles', id: 'mx_s', layer: null, tileType: 'webp' } });
    expect(v.vector).toBeNull();
    expect(v.hosted).toEqual({ tileType: 'webp', layer: null });
    expect(vp.notDrawn?.(v)).toBeNull();
  });

  it('says a vector archive without a layer is not drawn', () => {
    const v = view({ source: { type: 'pmtiles', id: 'mx_s', layer: null, tileType: 'mvt' } });
    expect(vp.notDrawn?.(v)).toBe('app_view_hosted_no_layer');
  });

  it('offers zoom and style; no table, download nor server extent', () => {
    const v = vector();
    expect(can(v, 'zoom')).toBe(true);
    expect(can(v, 'editStyle')).toBe(true);
    expect(can(v, 'share')).toBe(true);
    for (const c of ['table', 'download', 'code', 'serverExtent'] as const)
      expect(can(v, c)).toBe(false);
    expect(vectorStyled('vp')).toBe(true);
  });

  it('reads its file through the API with the pmtiles protocol', () => {
    expect(fileUrl(tiles, 'V1')).toBe('https://app.test/api/projects/P/views/V1/file');
    const { ctx, map, added } = context();
    const drawn = vp.renderer?.add(vector(), ctx);
    expect(map.addSource).toHaveBeenCalledWith('mx-view-src:V1', {
      type: 'vector',
      url: 'pmtiles://https://app.test/api/projects/P/views/V1/file',
    });
    expect(drawn?.layers.length).toBeGreaterThan(0);
    expect(added.every((l) => (l as { 'source-layer'?: string })['source-layer'] === 'tiny')).toBe(
      true,
    );
  });

  it('draws a raster archive as a raster layer', () => {
    const { ctx, map, added } = context();
    const v = view({ source: { type: 'pmtiles', id: 'mx_s', layer: null, tileType: 'png' } });
    vp.renderer?.add(v, ctx);
    expect(map.addSource).toHaveBeenCalledWith('mx-view-src:V1', {
      type: 'raster',
      url: 'pmtiles://https://app.test/api/projects/P/views/V1/file',
      tileSize: 256,
    });
    expect(added).toEqual([{ id: 'mx-view:V1:raster', type: 'raster', source: 'mx-view-src:V1' }]);
  });

  it('draws nothing without a project', () => {
    const { ctx } = context();
    expect(vp.renderer?.add(vector(), { ...ctx, tiles: null })).toBeNull();
  });

  it('draws the layers again on a new style, the source too on another layer', () => {
    const before = vector().vector;
    expect(vp.renderer?.update?.(before, vector({ style: { rules: [] } }))).toBe('layers');
    const other = view({ source: { type: 'pmtiles', id: 'mx_s', layer: 'b', tileType: 'mvt' } });
    expect(vp.renderer?.update?.(before, other)).toBe('all');
  });
});

describe('PMTiles views, as vector views', () => {
  it('filters by the legend classes, and styles only a known geometry', () => {
    const v = vector({
      attribute: { name: 'name', type: 'string' },
      style: { rules: [{ value: 'alpha', color: '#ff0000' }] },
    });
    expect(vp.renderer?.filters).toBeTypeOf('function');
    const unknown = view({
      source: { type: 'pmtiles', id: 'mx_s', layer: 'tiny', tileType: 'mvt' },
    });
    expect(can(unknown, 'editStyle')).toBe(false);
    expect(can(v, 'editStyle')).toBe(true);
  });
});
