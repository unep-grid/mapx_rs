// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import { buildWmsFeatureInfoUrl, lngLatToMercator, parseWmsFeatureInfo } from './wms-query';

describe('wms-query', () => {
  it('projects WGS84 coordinates to EPSG:3857', () => {
    const [x, y] = lngLatToMercator(0, 0);
    expect(x).toBeCloseTo(0, 4);
    expect(y).toBeCloseTo(0, 4);
    const [x2] = lngLatToMercator(180, 0);
    expect(x2).toBeCloseTo(20037508.34, 1);
  });

  it('builds a WMS 1.1.1 GetFeatureInfo URL with SRS/X/Y', () => {
    const tile =
      'https://example.org/wms?service=WMS&request=GetMap&version=1.1.1&layers=forest&bbox={bbox-epsg-3857}&width=512&height=512';
    const url = buildWmsFeatureInfoUrl(tile, [10, 20, 30, 40], 11);
    expect(url).not.toBeNull();
    const u = new URL(url ?? '');
    expect(u.searchParams.get('REQUEST')).toBe('GetFeatureInfo');
    expect(u.searchParams.get('QUERY_LAYERS')).toBe('forest');
    expect(u.searchParams.get('SRS')).toBe('EPSG:3857');
    expect(u.searchParams.get('X')).toBe('5');
    expect(u.searchParams.get('Y')).toBe('5');
    expect(u.searchParams.get('WIDTH')).toBe('11');
    expect(u.searchParams.get('BBOX')).toBe('10,20,30,40');
  });

  it('builds a WMS 1.3.0 GetFeatureInfo URL with CRS/I/J', () => {
    const tile =
      'https://example.org/wms?service=WMS&request=GetMap&version=1.3.0&layers=soil&bbox={bbox-epsg-3857}';
    const url = buildWmsFeatureInfoUrl(tile, [1, 2, 3, 4], 11);
    expect(url).not.toBeNull();
    const u = new URL(url ?? '');
    expect(u.searchParams.get('CRS')).toBe('EPSG:3857');
    expect(u.searchParams.get('I')).toBe('5');
    expect(u.searchParams.get('J')).toBe('5');
  });

  it('returns null for non-WMS URLs', () => {
    expect(
      buildWmsFeatureInfoUrl('https://tiles.example.org/{z}/{x}/{y}.png', [0, 0, 1, 1], 11),
    ).toBeNull();
  });

  it('parses GeoJSON features and ignores XML exceptions', () => {
    const rows = parseWmsFeatureInfo(
      JSON.stringify({
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', properties: { band_1: 42, label: 'Forest' } },
          { type: 'Feature', properties: {} },
        ],
      }),
      'application/json',
    );
    expect(rows).toEqual([{ band_1: 42, label: 'Forest' }]);

    expect(
      parseWmsFeatureInfo('<ServiceExceptionReport>err</ServiceExceptionReport>', 'text/xml'),
    ).toEqual([]);
  });
});
