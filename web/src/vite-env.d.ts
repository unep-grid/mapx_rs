// SPDX-License-Identifier: GPL-3.0-or-later
// Build-time variables of the app (Vite `VITE_*`), see docs/map.md.

interface ImportMetaEnv {
  /** S3 proxy of the MapX API serving the map assets; default https://api.mapx.org/s3 (D-14). */
  readonly VITE_MAPX_ASSET_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
// SPDX-License-Identifier: GPL-3.0-or-later
// The part of shpjs (MIT, no types) the local views use.
declare module 'shpjs' {
  /** Geometries of a `.shp`, reprojected from the `.prj` text. */
  export function parseShp(shp: Uint8Array, prj?: string): unknown[];
  /** Records of a `.dbf`, decoded after the `.cpg` text. */
  export function parseDbf(dbf: Uint8Array, cpg?: string): Record<string, unknown>[];
  /** Geometries and records as a feature collection. */
  export function combine(parts: [unknown[], Record<string, unknown>[] | undefined]): unknown;
}
