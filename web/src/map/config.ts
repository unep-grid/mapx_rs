// SPDX-License-Identifier: GPL-3.0-or-later
// Where the basemap comes from (docs/map.md). Build-time Vite variables:
//   VITE_MAPX_BASEMAP_URL  PMTiles archive (Protomaps basemap schema)
//   VITE_MAPX_GLYPHS_URL   glyph PBFs, with {fontstack} and {range}
// Unset: files under /basemap/ of the app (web/public/basemap/, git-ignored,
// filled by `npm run basemap:fetch`).

export interface BasemapEnv {
  VITE_MAPX_BASEMAP_URL?: string;
  VITE_MAPX_GLYPHS_URL?: string;
}

export interface BasemapConfig {
  /** Absolute http(s) URL of the PMTiles archive, read with range requests. */
  pmtiles: string;
  /** Absolute http(s) URL template of the glyph PBFs. */
  glyphs: string;
}

const DEFAULT_PMTILES = '/basemap/world.pmtiles';
const DEFAULT_GLYPHS = '/basemap/fonts/{fontstack}/{range}.pbf';

function absolute(name: keyof BasemapEnv, value: string | undefined, fallback: string, origin: string): string {
  const raw = value?.trim() || fallback;
  const url = new URL(raw, origin);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${name} must be an http(s) URL`);
  }
  // URL() escapes the braces of the glyph template; MapLibre needs them raw.
  return url.href.replaceAll('%7B', '{').replaceAll('%7D', '}');
}

export function basemapConfig(env: BasemapEnv, origin: string): BasemapConfig {
  const glyphs = absolute('VITE_MAPX_GLYPHS_URL', env.VITE_MAPX_GLYPHS_URL, DEFAULT_GLYPHS, origin);
  if (!glyphs.includes('{fontstack}') || !glyphs.includes('{range}')) {
    throw new Error('VITE_MAPX_GLYPHS_URL must contain {fontstack} and {range}');
  }
  return { pmtiles: absolute('VITE_MAPX_BASEMAP_URL', env.VITE_MAPX_BASEMAP_URL, DEFAULT_PMTILES, origin), glyphs };
}
