// SPDX-License-Identifier: GPL-3.0-or-later
// Build-time variables of the app (Vite `VITE_*`), see docs/map.md.

interface ImportMetaEnv {
  /** PMTiles archive of the basemap; default /basemap/world.pmtiles. */
  readonly VITE_MAPX_BASEMAP_URL?: string;
  /** Glyph PBF template with {fontstack} and {range}; default /basemap/fonts/… */
  readonly VITE_MAPX_GLYPHS_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
