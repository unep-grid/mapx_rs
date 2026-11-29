// SPDX-License-Identifier: GPL-3.0-or-later
import {
  cameraOf,
  decodeProjectMap,
  DEFAULT_PROJECT_MAP,
  globeAllowed,
  maxBoundsOf,
  normalizeExtent,
} from './map-settings';

const STORED = {
  mapPosition: {
    e: 11,
    n: 48,
    s: 44,
    w: 2,
    z: 5.5,
    lat: 46.2,
    lng: 6.1,
    pitch: 0,
    bearing: -20,
    fitToBounds: false,
    useMaxBounds: false,
  },
  mapProjection: { name: 'globe', disableGlobe: false },
  mapBoundaryType: 'wmo',
  countries: ['CHE', 'FRA', 7, 'toolong'],
  theme: 'color_dark',
};

describe('decodeProjectMap', () => {
  it('reads the stored legacy shapes', () => {
    const m = decodeProjectMap(STORED);
    expect(m).toMatchObject({
      globe: true,
      disableGlobe: false,
      boundaryType: 'wmo',
      countries: ['CHE', 'FRA'],
      theme: 'color_dark',
    });
    expect(m.position).toMatchObject({
      zoom: 5.5,
      lat: 46.2,
      lng: 6.1,
      bearing: -20,
      extent: [2, 44, 11, 48],
    });
  });

  it('falls back on missing or odd values', () => {
    expect(decodeProjectMap({})).toEqual(DEFAULT_PROJECT_MAP);
    const m = decodeProjectMap({
      mapPosition: { lat: 95, lng: 0, zoom: 30, n: 1, s: 5, e: 1, w: 0 },
      mapBoundaryType: 'disputed',
    });
    expect(m.boundaryType).toBe('un');
    // MapLibre throws on a latitude past 90: dropped. Zoom clamped. Extent reordered.
    expect(m.position).toMatchObject({ zoom: 22, lat: null, extent: [0, 1, 1, 5] });
    expect(decodeProjectMap({ mapPosition: { n: 1 } }).position?.extent).toBeNull();
  });
});

describe('cameraOf and maxBoundsOf', () => {
  it('jumps to the centre, or fits the extent when asked', () => {
    const m = decodeProjectMap(STORED);
    expect(cameraOf(m.position)).toEqual({
      kind: 'jump',
      center: [6.1, 46.2],
      zoom: 5.5,
      pitch: 0,
      bearing: -20,
    });
    // A partial position gets the legacy defaults: no tilt or rotation of the previous project stays.
    expect(cameraOf(decodeProjectMap({ mapPosition: { lat: 46 } }).position)).toEqual({
      kind: 'jump',
      center: [0, 46],
      zoom: 1,
      pitch: 0,
      bearing: 0,
    });
    const fit = decodeProjectMap({
      ...STORED,
      mapPosition: { ...STORED.mapPosition, fitToBounds: true },
    });
    expect(cameraOf(fit.position)).toEqual({
      kind: 'fit',
      bounds: [
        [2, 44],
        [11, 48],
      ],
    });
    expect(cameraOf(null)).toBeNull();
    expect(
      cameraOf(decodeProjectMap({ mapPosition: { fitToBounds: true } }).position),
    ).toMatchObject({ kind: 'jump', zoom: 1 });
  });

  it('limits panning only with a whole extent, and then offers no globe', () => {
    const limited = decodeProjectMap({
      ...STORED,
      mapPosition: { ...STORED.mapPosition, useMaxBounds: true },
    });
    expect(maxBoundsOf(limited.position)).toEqual([
      [2, 44],
      [11, 48],
    ]);
    expect(globeAllowed(limited)).toBe(false);
    expect(maxBoundsOf(decodeProjectMap(STORED).position)).toBeNull();
    expect(globeAllowed(decodeProjectMap(STORED))).toBe(true);
    expect(
      globeAllowed(decodeProjectMap({ mapProjection: { name: 'mercator', disableGlobe: true } })),
    ).toBe(false);
  });
});

describe('normalizeExtent', () => {
  it('orders, clamps and widens the sides as legacy validateBounds', () => {
    expect(normalizeExtent(11, 48, 2, 44)).toEqual([2, 44, 11, 48]);
    expect(normalizeExtent(-200, -95, 200, 95)).toEqual([-180, -90, 180, 90]);
    expect(normalizeExtent(5, 10, 5, 10)).toEqual([5, 10, 5.5, 10.5]);
    expect(normalizeExtent(179.9, 89.9, 179.9, 89.9)).toEqual([179.9, 89.9, 180, 90]);
  });
});
