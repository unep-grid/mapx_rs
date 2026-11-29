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
  /** GeoJSON of the layers of a zipped shapefile: one collection, or one per layer. */
  export function parseZip(buffer: ArrayBuffer | Uint8Array): Promise<unknown>;
}
