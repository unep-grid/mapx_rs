// SPDX-License-Identifier: GPL-3.0-or-later
// Where the map assets come from (docs/map.md, D-14). Build-time variable:
//   VITE_MAPX_ASSET_BASE_URL  S3 proxy of the MapX API serving layers/,
//                             style/ and masks/ (default https://api.mapx.org/s3)

export interface MapEnv {
  VITE_MAPX_ASSET_BASE_URL?: string;
}

export const DEFAULT_ASSET_BASE = 'https://api.mapx.org/s3';

/** Absolute http(s) asset base without a trailing slash. */
export function assetBase(env: MapEnv, origin: string): string {
  const raw = env.VITE_MAPX_ASSET_BASE_URL?.trim() || DEFAULT_ASSET_BASE;
  const url = new URL(raw, origin);
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new Error('VITE_MAPX_ASSET_BASE_URL must be an http(s) URL');
  if (url.search || url.hash)
    throw new Error('VITE_MAPX_ASSET_BASE_URL must not carry a query or fragment');
  return url.href.replace(/\/+$/, '');
}
