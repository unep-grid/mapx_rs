// SPDX-License-Identifier: GPL-3.0-or-later
// Deterministic basemap for e2e: a few GeoJSON features in the Protomaps
// schema layers the style reads, cut into vector tiles (geojson-vt, vt-pbf)
// and written as an uncompressed PMTiles v3 archive. Generated at test time
// (e2e/global-setup.ts); no map data is committed. The features are made up,
// so no data licence applies.
import { GeoJSONVT } from '@maplibre/geojson-vt';
import { fromGeojsonVt } from '@maplibre/vt-pbf';
import type { Feature as GeoFeature, Geometry, Polygon } from 'geojson';
import { zxyToTileId } from 'pmtiles';

export const FIXTURE_MAX_ZOOM = 4;

/** A sea around 0°, 0°: the map centre at low zoom is always this water. */
export const FIXTURE_SEA = { name: 'Fixture Sea', bbox: [-40, -30, 40, 30] as const };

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

const LAYERS: Record<string, Feature[]> = {
  water: [{ type: 'Feature', properties: { kind: 'ocean', name: FIXTURE_SEA.name }, geometry: box(FIXTURE_SEA.bbox) }],
  landcover: [{ type: 'Feature', properties: { kind: 'forest' }, geometry: box([60, 10, 100, 40]) }],
  boundaries: [
    {
      type: 'Feature',
      properties: { kind: 'country' },
      geometry: { type: 'LineString', coordinates: [[-120, 50], [-60, 50]] },
    },
  ],
};

interface Entry {
  tileId: number;
  data: Uint8Array;
}

/** Vector tiles of every non-empty z/x/y up to FIXTURE_MAX_ZOOM, by tile id. */
function tiles(): Entry[] {
  const indexes = Object.entries(LAYERS).map(
    ([name, features]) =>
      [name, new GeoJSONVT({ type: 'FeatureCollection', features }, { maxZoom: FIXTURE_MAX_ZOOM, indexMaxZoom: FIXTURE_MAX_ZOOM })] as const,
  );
  const out: Entry[] = [];
  for (let z = 0; z <= FIXTURE_MAX_ZOOM; z++) {
    for (let x = 0; x < 2 ** z; x++) {
      for (let y = 0; y < 2 ** z; y++) {
        const layers = Object.fromEntries(
          indexes.flatMap(([name, index]) => {
            const tile = index.getTile(z, x, y);
            return tile && tile.features.length > 0 ? [[name, tile]] : [];
          }),
        );
        if (Object.keys(layers).length === 0) continue;
        out.push({ tileId: zxyToTileId(z, x, y), data: fromGeojsonVt(layers, { version: 2, extent: 4096 }) });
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
  const ids: number[] = [];
  let last = 0;
  for (const e of entries) {
    ids.push(e.tileId - last);
    last = e.tileId;
  }
  const offsets = entries.map((e, i) => {
    const prev = entries[i - 1];
    return prev && e.offset === prev.offset + prev.length ? 0 : e.offset + 1;
  });
  return Uint8Array.from(
    varints([entries.length, ...ids, ...entries.map(() => 1), ...entries.map((e) => e.length), ...offsets]),
  );
}

/** The fixture archive. */
export function basemapFixture(): Uint8Array {
  const entries = tiles();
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
      vector_layers: Object.keys(LAYERS).map((id) => ({ id, fields: {} })),
    }),
  );
  const HEADER = 127;
  const dirOffset = HEADER;
  const metaOffset = dirOffset + dir.length;
  const dataOffset = metaOffset + metadata.length;
  const out = new Uint8Array(dataOffset + offset);
  const view = new DataView(out.buffer);
  out.set(new TextEncoder().encode('PMTiles'), 0);
  out[7] = 3;
  const u64 = (at: number, v: number) => view.setBigUint64(at, BigInt(v), true);
  u64(8, dirOffset);
  u64(16, dir.length);
  u64(24, metaOffset);
  u64(32, metadata.length);
  u64(40, dataOffset); // leaf directories: none
  u64(48, 0);
  u64(56, dataOffset);
  u64(64, offset);
  u64(72, entries.length); // addressed tiles
  u64(80, entries.length); // tile entries
  u64(88, entries.length); // tile contents
  out[96] = 1; // clustered
  out[97] = 1; // internal compression: none
  out[98] = 1; // tile compression: none
  out[99] = 1; // tile type: MVT
  out[100] = 0; // min zoom
  out[101] = FIXTURE_MAX_ZOOM;
  view.setInt32(102, -180e7, true);
  view.setInt32(106, -85e7, true);
  view.setInt32(110, 180e7, true);
  view.setInt32(114, 85e7, true);
  out[118] = 0; // centre zoom, lon, lat
  view.setInt32(119, 0, true);
  view.setInt32(123, 0, true);
  out.set(dir, dirOffset);
  out.set(metadata, metaOffset);
  for (const [i, e] of entries.entries()) out.set(e.data, dataOffset + (placed[i]?.offset ?? 0));
  return out;
}
