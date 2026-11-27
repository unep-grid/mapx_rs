// SPDX-License-Identifier: GPL-3.0-or-later
import { cameraOf, decodeProjectMap, DEFAULT_PROJECT_MAP, globeAllowed, maxBoundsOf } from './map-settings';

const STORED = {
  mapPosition: { e: 11, n: 48, s: 44, w: 2, z: 5.5, lat: 46.2, lng: 6.1, pitch: 0, bearing: -20, fitToBounds: false, useMaxBounds: false },
  mapProjection: { name: 'globe', disableGlobe: false },
  mapBoundaryType: 'wmo',
  countries: ['CHE', 'FRA', 7, 'toolong'],
  theme: 'color_dark',
};

describe('decodeProjectMap', () => {
  it('reads the stored legacy shapes', () => {
    const m = decodeProjectMap(STORED);
    expect(m).toMatchObject({ globe: true, disableGlobe: false, boundaryType: 'wmo', countries: ['CHE', 'FRA'], theme: 'color_dark' });
    expect(m.position).toMatchObject({ zoom: 5.5, lat: 46.2, lng: 6.1, bearing: -20, extent: [2, 44, 11, 48] });
  });

  it('falls back on missing or odd values', () => {
    expect(decodeProjectMap({})).toEqual(DEFAULT_PROJECT_MAP);
    const m = decodeProjectMap({ mapPosition: { lat: 0, lng: 0, zoom: 1, n: 1, s: 5, e: 1, w: 0 }, mapBoundaryType: 'disputed' });
    expect(m.boundaryType).toBe('un');
    expect(m.position).toMatchObject({ zoom: 1, extent: null });
  });
});

describe('cameraOf and maxBoundsOf', () => {
  it('jumps to the centre, or fits the extent when asked', () => {
    const m = decodeProjectMap(STORED);
    expect(cameraOf(m.position)).toEqual({ kind: 'jump', center: [6.1, 46.2], zoom: 5.5, pitch: 0, bearing: -20 });
    const fit = decodeProjectMap({ ...STORED, mapPosition: { ...STORED.mapPosition, fitToBounds: true } });
    expect(cameraOf(fit.position)).toEqual({ kind: 'fit', bounds: [[2, 44], [11, 48]] });
    expect(cameraOf(null)).toBeNull();
    expect(cameraOf(decodeProjectMap({ mapPosition: { fitToBounds: true } }).position)).toBeNull();
  });

  it('limits panning only with a whole extent, and then offers no globe', () => {
    const limited = decodeProjectMap({ ...STORED, mapPosition: { ...STORED.mapPosition, useMaxBounds: true } });
    expect(maxBoundsOf(limited.position)).toEqual([[2, 44], [11, 48]]);
    expect(globeAllowed(limited)).toBe(false);
    expect(maxBoundsOf(decodeProjectMap(STORED).position)).toBeNull();
    expect(globeAllowed(decodeProjectMap(STORED))).toBe(true);
    expect(globeAllowed(decodeProjectMap({ mapProjection: { name: 'mercator', disableGlobe: true } }))).toBe(false);
  });
});
