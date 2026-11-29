// SPDX-License-Identifier: MIT
// Ported from mapx-style (https://github.com/unep-grid/mapx-style), Copyright (c) 2026 UNEP/GRID-Geneva; see ./NOTICE.md.
/**
 * The MapX MapLibre style, resolved for an asset base. `style.json` stays a
 * verbatim copy of upstream; adaptations to MapLibre 6 happen here:
 * - terrain and hillshade read the Mapterhorn terrarium tiles directly
 *   (native `raster-dem`, no maplibre-contour);
 * - contours, which need maplibre-contour, are left out.
 */
import type { LayerSpecification, SourceSpecification, StyleSpecification } from 'maplibre-gl';

import { glyphsUrl, spriteUrls } from './assets';
import rawStyle from './style.json' with { type: 'json' };

/** Terrain tiles (terrarium, 512 px, land only), as upstream. */
export const DEM_TILES = 'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp';

const DEM_SOURCES = ['terrain', 'terrain_hillshade'] as const;
const CONTOUR_SOURCE = 'contours';

/** Empty background layer marking where MapX views are inserted (`beforeId`). */
export const VIEWS_ANCHOR_LAYER = 'mxlayers';

export interface StyleOptions {
  /** Asset store base, e.g. `https://api.mapx.org/s3`. */
  base: string;
  /** Replace or add sources by id (tests, other deployments). */
  sourceOverrides?: Readonly<Record<string, SourceSpecification>>;
}

const PLACEHOLDER = '__S3_BASE__';

export function buildStyle({ base, sourceOverrides = {} }: StyleOptions): StyleSpecification {
  const root = base.replace(/\/+$/, '');
  const style = JSON.parse(
    JSON.stringify(rawStyle).replaceAll(PLACEHOLDER, root),
  ) as StyleSpecification;

  style.glyphs = glyphsUrl(root);
  style.sprite = spriteUrls(root);

  for (const id of DEM_SOURCES) {
    const src = style.sources[id];
    if (src?.type === 'raster-dem') style.sources[id] = { ...src, tiles: [DEM_TILES] };
  }

  style.sources = Object.fromEntries(
    Object.entries(style.sources).filter(([id]) => id !== CONTOUR_SOURCE),
  );
  style.layers = style.layers.filter(
    (l: LayerSpecification) => !('source' in l) || l.source !== CONTOUR_SOURCE,
  );

  for (const [id, source] of Object.entries(sourceOverrides))
    style.sources[id] = structuredClone(source);
  return style;
}

/** Hosts other than the asset base that the style may reach (attribution, CSP, tests). */
export const THIRD_PARTY_TILE_HOSTS = ['tiles.mapterhorn.com', 'tiles.maps.eox.at'] as const;
