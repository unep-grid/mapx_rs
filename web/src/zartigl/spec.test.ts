// SPDX-License-Identifier: GPL-3.0-or-later
import { decodeZartigl, zartiglOptions } from './spec';

describe('decodeZartigl', () => {
  it('reads the stored settings', () => {
    const spec = decodeZartigl({
      zartigl: {
        layer: ' ocean-current-velocity ',
        source: 'geovideo',
        timeRange: { trailing: 'P1M' },
        time: '2025-01-01T00:00:00Z',
        depth: -10,
        geoVideo: { autoplay: true, loop: false, stepsPerSecond: 4, extra: 1 },
        style: { palette: 'thermal', raster: { opacity: 0.8 } },
      },
    });
    expect(spec).toEqual({
      layer: 'ocean-current-velocity',
      source: 'geovideo',
      timeRange: { trailing: 'P1M' },
      time: '2025-01-01T00:00:00Z',
      depth: -10,
      geoVideo: { autoplay: true, loop: false, stepsPerSecond: 4 },
      style: { palette: 'thermal', raster: { opacity: 0.8 } },
    });
  });

  it('has no layer without one, and drops what it cannot read', () => {
    expect(decodeZartigl({})).toBeNull();
    expect(decodeZartigl({ zartigl: { layer: '' } })).toBeNull();
    expect(
      decodeZartigl({
        zartigl: {
          layer: 'sst',
          source: 3,
          depth: 'deep',
          timeRange: { trailing: 4 },
          geoVideo: 'fast',
          style: [],
        },
      }),
    ).toEqual({
      layer: 'sst',
      source: 'auto',
      timeRange: null,
      time: null,
      depth: null,
      geoVideo: {},
      style: {},
    });
  });

  it('gives the zartigl options of a view', () => {
    const spec = decodeZartigl({ zartigl: { layer: 'sst', depth: 0 } });
    if (!spec) throw new Error('spec');
    expect(zartiglOptions(spec)).toEqual({
      layer: 'sst',
      source: 'auto',
      depth: 0,
      geoVideo: {},
      style: {},
    });
  });
});
