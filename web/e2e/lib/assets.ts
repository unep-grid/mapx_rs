// SPDX-License-Identifier: GPL-3.0-or-later
// Offline stand-in for the MapX asset store (D-14) in e2e: the gate never
// needs the internet. The e2e dev server builds the app with
// VITE_MAPX_ASSET_BASE_URL = E2E_ASSET_BASE (playwright.config.ts); every
// request to it, and to the style's third-party tile hosts, is answered
// here. The basemap archive is generated at test time from made-up shapes
// (no data licence applies): land east of 0°, a lake, open sea elsewhere.
import { GeoJSONVT } from '@maplibre/geojson-vt';
import { fromGeojsonVt } from '@maplibre/vt-pbf';
import type { Page, Route } from '@playwright/test';
import type { Feature as GeoFeature, Geometry, Polygon } from 'geojson';
import { zxyToTileId } from 'pmtiles';

export const E2E_ASSET_BASE = 'http://assets.mapx.test/s3';
export const THIRD_PARTY_HOSTS = ['tiles.mapterhorn.com', 'tiles.maps.eox.at'];
/** A 1×1 transparent PNG: the sprite sheet stand-in. */
const EMPTY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);
const MAX_ZOOM = 4;

type Feature = GeoFeature<Geometry, Record<string, string | number>>;

const box = ([w, s, e, n]: readonly [number, number, number, number]): Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ],
  ],
});

/** Land east of 10°E; the map centre at 0°, 0° stays open sea. */
export const FIXTURE_LAND = [10, -60, 170, 70] as const;

const BASEMAP: Record<string, Feature[]> = {
  earth: [{ type: 'Feature', properties: { kind: 'earth' }, geometry: box(FIXTURE_LAND) }],
  water: [
    {
      type: 'Feature',
      properties: { kind: 'lake', name: 'Fixture Lake', 'name:fr': 'Lac Fixture' },
      geometry: box([40, 10, 60, 30]),
    },
  ],
};

interface Entry {
  tileId: number;
  data: Uint8Array;
}

function tiles(layers: Record<string, Feature[]>): Entry[] {
  const indexes = Object.entries(layers).map(
    ([name, features]) =>
      [
        name,
        new GeoJSONVT(
          { type: 'FeatureCollection', features },
          { maxZoom: MAX_ZOOM, indexMaxZoom: MAX_ZOOM },
        ),
      ] as const,
  );
  const out: Entry[] = [];
  for (let z = 0; z <= MAX_ZOOM; z++) {
    for (let x = 0; x < 2 ** z; x++) {
      for (let y = 0; y < 2 ** z; y++) {
        const found = Object.fromEntries(
          indexes.flatMap(([name, index]) => {
            const tile = index.getTile(z, x, y);
            return tile && tile.features.length > 0 ? [[name, tile]] : [];
          }),
        );
        if (Object.keys(found).length === 0) continue;
        out.push({
          tileId: zxyToTileId(z, x, y),
          data: fromGeojsonVt(found, { version: 2, extent: 4096 }),
        });
      }
    }
  }
  return out.sort((a, b) => a.tileId - b.tileId);
}

function varints(values: number[]): number[] {
  const bytes: number[] = [];
  for (let v of values) {
    while (v >= 0x80) {
      bytes.push((v % 0x80) | 0x80);
      v = Math.floor(v / 0x80);
    }
    bytes.push(v);
  }
  return bytes;
}

/** PMTiles v3 root directory (spec: counts, delta ids, run lengths, lengths, offsets). */
function directory(entries: { tileId: number; offset: number; length: number }[]): Uint8Array {
  let last = 0;
  const ids = entries.map((e) => {
    const d = e.tileId - last;
    last = e.tileId;
    return d;
  });
  const offsets = entries.map((e, i) => {
    const prev = entries[i - 1];
    return prev && e.offset === prev.offset + prev.length ? 0 : e.offset + 1;
  });
  return Uint8Array.from(
    varints([
      entries.length,
      ...ids,
      ...entries.map(() => 1),
      ...entries.map((e) => e.length),
      ...offsets,
    ]),
  );
}

/** An uncompressed PMTiles v3 archive of the given vector layers (may be empty). */
export function pmtilesArchive(layers: Record<string, Feature[]>): Uint8Array {
  const entries = tiles(layers);
  let offset = 0;
  const placed = entries.map((e) => {
    const p = { tileId: e.tileId, offset, length: e.data.length };
    offset += e.data.length;
    return p;
  });
  const dir = directory(placed);
  const metadata = new TextEncoder().encode(
    JSON.stringify({
      name: 'MapX e2e fixture',
      vector_layers: Object.keys(layers).map((id) => ({ id, fields: {} })),
    }),
  );
  const HEADER = 127;
  const metaOffset = HEADER + dir.length;
  const dataOffset = metaOffset + metadata.length;
  const out = new Uint8Array(dataOffset + offset);
  const view = new DataView(out.buffer);
  out.set(new TextEncoder().encode('PMTiles'), 0);
  out[7] = 3;
  const u64 = (at: number, v: number) => view.setBigUint64(at, BigInt(v), true);
  u64(8, HEADER);
  u64(16, dir.length);
  u64(24, metaOffset);
  u64(32, metadata.length);
  u64(40, dataOffset); // leaf directories: none
  u64(48, 0);
  u64(56, dataOffset);
  u64(64, offset);
  u64(72, entries.length);
  u64(80, entries.length);
  u64(88, entries.length);
  out[96] = 1; // clustered
  out[97] = 1; // internal compression: none
  out[98] = 1; // tile compression: none
  out[99] = 1; // tile type: MVT
  out[100] = 0;
  out[101] = MAX_ZOOM;
  view.setInt32(102, -180e7, true);
  view.setInt32(106, -85e7, true);
  view.setInt32(110, 180e7, true);
  view.setInt32(114, 85e7, true);
  out[118] = 0;
  view.setInt32(119, 0, true);
  view.setInt32(123, 0, true);
  out.set(dir, HEADER);
  out.set(metadata, metaOffset);
  for (const [i, e] of entries.entries()) out.set(e.data, dataOffset + (placed[i]?.offset ?? 0));
  return out;
}

const ARCHIVES: Record<string, Uint8Array> = {
  'layers/protomaps_basemap__v0.pmtiles': pmtilesArchive(BASEMAP),
  'layers/mapx_borders__v2.pmtiles': pmtilesArchive({}),
  'layers/bathymetry__v0.pmtiles': pmtilesArchive({}),
  'layers/wmo_borders__v0.pmtiles': pmtilesArchive({}),
};

const MASK = JSON.stringify({
  type: 'Polygon',
  coordinates: [box([100, 0, 110, 10]).coordinates[0]],
});

/** Serves `bytes`, honouring a single `Range: bytes=a-b` as PMTiles reads it. */
async function serveBytes(route: Route, bytes: Uint8Array): Promise<void> {
  const range = /^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range ?? '');
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-expose-headers': 'content-range, content-length',
  };
  if (!range)
    return route.fulfill({
      status: 200,
      headers: { ...cors, 'content-type': 'application/octet-stream' },
      body: Buffer.from(bytes),
    });
  const start = Number(range[1]);
  if (start >= bytes.length) {
    return route.fulfill({
      status: 416,
      headers: { ...cors, 'content-range': `bytes */${bytes.length}` },
      body: '',
    });
  }
  const end = Math.min(range[2] ? Number(range[2]) : bytes.length - 1, bytes.length - 1);
  return route.fulfill({
    status: 206,
    headers: {
      ...cors,
      'content-type': 'application/octet-stream',
      'content-range': `bytes ${start}-${end}/${bytes.length}`,
    },
    body: Buffer.from(bytes.subarray(start, end + 1)),
  });
}

const notFound = (route: Route) =>
  route.fulfill({
    status: 404,
    headers: { 'access-control-allow-origin': '*', 'content-type': 'text/plain' },
    body: 'not found',
  });

/** Answers the asset store and third-party tile hosts for this page. */
export async function routeAssets(page: Page): Promise<void> {
  await page.route(`${E2E_ASSET_BASE}/**`, async (route) => {
    const key =
      route
        .request()
        .url()
        .slice(E2E_ASSET_BASE.length + 1)
        .split('?')[0] ?? '';
    const archive = ARCHIVES[key];
    if (archive) return serveBytes(route, archive);
    if (key.startsWith('masks/')) {
      return route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
        body: MASK,
      });
    }
    const cors = { 'access-control-allow-origin': '*' };
    // Glyph ranges: an empty protobuf is a valid range without glyphs, so
    // labels draw nothing (deterministic and fast) instead of falling back
    // to local rendering.
    if (/^style\/v1\/glyphs\/[^/]+\/\d+-\d+\.pbf$/.test(decodeURIComponent(key))) {
      return route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/x-protobuf' },
        body: Buffer.alloc(0),
      });
    }
    // Sprites: an empty index, sprite catalog, and a 1×1 sheet.
    if (key === 'style/v1/sprites/sprite-index.json') {
      return route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json' },
        body: JSON.stringify({ version: 1, sprites: {}, count: 0, icons: [] }),
      });
    }
    if (/^style\/v1\/sprites\/sprite(_patterns)?(@2x)?\.json$/.test(key)) {
      return route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json' },
        body: '{}',
      });
    }
    if (/^style\/v1\/sprites\/sprite(_patterns)?(@2x)?\.png$/.test(key)) {
      return route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'image/png' },
        body: EMPTY_PNG,
      });
    }
    // Anything else is a request the app should not make: answer 500, so it
    // surfaces as an error in appErrors().
    return route.fulfill({
      status: 500,
      headers: { 'access-control-allow-origin': '*' },
      body: `unexpected asset ${key}`,
    });
  });
  for (const host of THIRD_PARTY_HOSTS) await page.route(`https://${host}/**`, notFound);
}
