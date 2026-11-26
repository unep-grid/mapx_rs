// SPDX-License-Identifier: GPL-3.0-or-later
import { basemapConfig } from './config';

const origin = 'http://127.0.0.1:4180';

describe('basemapConfig', () => {
  it('defaults to the git-ignored files under /basemap/ of the app origin', () => {
    expect(basemapConfig({}, origin)).toEqual({
      pmtiles: 'http://127.0.0.1:4180/basemap/world.pmtiles',
      glyphs: 'http://127.0.0.1:4180/basemap/fonts/{fontstack}/{range}.pbf',
    });
  });

  it('takes absolute URLs from the environment as they are', () => {
    expect(
      basemapConfig(
        {
          VITE_MAPX_BASEMAP_URL: 'https://cdn.example.org/basemap/world-20261120.pmtiles',
          VITE_MAPX_GLYPHS_URL: 'https://cdn.example.org/fonts/{fontstack}/{range}.pbf',
        },
        origin,
      ),
    ).toEqual({
      pmtiles: 'https://cdn.example.org/basemap/world-20261120.pmtiles',
      glyphs: 'https://cdn.example.org/fonts/{fontstack}/{range}.pbf',
    });
  });

  it('resolves relative URLs against the app origin and ignores blank values', () => {
    expect(basemapConfig({ VITE_MAPX_BASEMAP_URL: '/tiles/w.pmtiles', VITE_MAPX_GLYPHS_URL: '  ' }, origin)).toEqual({
      pmtiles: 'http://127.0.0.1:4180/tiles/w.pmtiles',
      glyphs: 'http://127.0.0.1:4180/basemap/fonts/{fontstack}/{range}.pbf',
    });
  });

  it('keeps the glyph placeholders unescaped', () => {
    expect(basemapConfig({ VITE_MAPX_GLYPHS_URL: 'fonts/{fontstack}/{range}.pbf' }, `${origin}/`).glyphs).toBe(
      'http://127.0.0.1:4180/fonts/{fontstack}/{range}.pbf',
    );
  });

  it.each([
    [{ VITE_MAPX_BASEMAP_URL: 'ftp://x/y.pmtiles' }, /VITE_MAPX_BASEMAP_URL/],
    [{ VITE_MAPX_GLYPHS_URL: 'https://x/fonts.pbf' }, /\{fontstack\}.*\{range\}/],
  ])('rejects an unusable value %j', (env, message) => {
    expect(() => basemapConfig(env, origin)).toThrow(message);
  });
});
