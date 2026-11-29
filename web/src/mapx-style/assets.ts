// SPDX-License-Identifier: MIT
// Ported from mapx-style (https://github.com/unep-grid/mapx-style), Copyright (c) 2026 UNEP/GRID-Geneva; see ./NOTICE.md.
/**
 * URLs of the style assets on the MapX asset store (`<base>/style/v<N>/…`):
 * glyphs, sprites, sprite index, SVG icons. `base` is the S3 proxy of the
 * MapX API, e.g. `https://api.mapx.org/s3` (D-14).
 */

/** Version of the published style assets (upstream `style_version.json`). */
export const STYLE_ASSET_VERSION = 1;

export const styleAssetBase = (base: string, version = STYLE_ASSET_VERSION): string =>
  `${base.replace(/\/+$/, '')}/style/v${version}`;

export const glyphsUrl = (base: string): string =>
  `${styleAssetBase(base)}/glyphs/{fontstack}/{range}.pbf`;

export const spriteUrls = (base: string): { id: string; url: string }[] => [
  { id: 'default', url: `${styleAssetBase(base)}/sprites/sprite` },
  { id: 'patterns', url: `${styleAssetBase(base)}/sprites/sprite_patterns` },
];

export const spriteIndexUrl = (base: string): string =>
  `${styleAssetBase(base)}/sprites/sprite-index.json`;

export const maskUrl = (base: string): string =>
  `${base.replace(/\/+$/, '')}/masks/un_2020_countries_mask__v0.geojson`;

/** URL of one SVG icon, with optional query parameters; null for an empty id. */
export function svgUrl(
  base: string,
  id: string,
  params?: Record<string, string | number | undefined>,
): string | null {
  if (!id) return null;
  const url = new URL(`${styleAssetBase(base)}/svg/${encodeURIComponent(id)}.svg`);
  for (const [k, v] of Object.entries(params ?? {}))
    if (v !== undefined) url.searchParams.set(k, String(v));
  return url.toString();
}
