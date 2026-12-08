// SPDX-License-Identifier: GPL-3.0-or-later
// The work of the local view tile worker (tiles.worker.ts), apart so it is
// tested without a worker: indexes by view id, built from the view's Blob,
// and tiles encoded as PBF.
import type { GeoJSONVT as Index, GeoJSONVTTile } from '@maplibre/geojson-vt';

/** The one layer of a local view's tiles. */
export const LOCAL_TILE_LAYER = 'features';
/** Tiles are cut to this zoom; MapLibre overzooms past it (as for its GeoJSON sources). */
export const LOCAL_TILE_MAXZOOM = 14;
const EXTENT = 4096;

export type TileRequest =
  | { type: 'load'; req: number; id: string; blob: Blob }
  | { type: 'tile'; req: number; id: string; z: number; x: number; y: number }
  | { type: 'cancel'; req: number }
  | { type: 'drop'; id: string };

/** Every load and tile request gets its reply, by its number (`null` data: nothing to draw). */
export type TileReply =
  | { type: 'loaded'; req: number; ok: boolean }
  | { type: 'tile'; req: number; data: ArrayBuffer | null };

export type TileIndexes = Map<string, Promise<Index | null>>;

/** The worker's state: indexes by view, tile requests canceled before they are made. */
export interface TileState {
  indexes: TileIndexes;
  canceled: Set<number>;
}

export interface TileLibs {
  GeoJSONVT: new (data: GeoJSON.GeoJSON, options?: Record<string, unknown>) => Index;
  fromGeojsonVt: (
    layers: Record<string, GeoJSONVTTile>,
    options?: { version: number; extent: number },
  ) => Uint8Array;
}

async function build(blob: Blob, libs: TileLibs): Promise<Index | null> {
  try {
    const data = JSON.parse(await blob.text()) as GeoJSON.GeoJSON;
    // Tiles of 512 px: tolerance 0.375 px (MapLibre's GeoJSON default), a 32 px buffer (circles and outlines at tile edges).
    return new libs.GeoJSONVT(data, {
      maxZoom: LOCAL_TILE_MAXZOOM,
      indexMaxZoom: 5,
      extent: EXTENT,
      buffer: 256,
      tolerance: 3,
      generateId: true,
    });
  } catch {
    return null;
  }
}

export async function handleTileMessage(
  state: TileState,
  msg: TileRequest,
  reply: (r: TileReply, transfer?: Transferable[]) => void,
  libs: TileLibs,
): Promise<void> {
  const { indexes } = state;
  if (msg.type === 'cancel') {
    // A cancel can cross the reply it was too late for: kept bounded.
    if (state.canceled.size > 10_000) state.canceled.clear();
    state.canceled.add(msg.req);
    return;
  }
  if (msg.type === 'drop') {
    indexes.delete(msg.id);
    return;
  }
  if (msg.type === 'load') {
    let index = indexes.get(msg.id);
    if (!index) {
      index = build(msg.blob, libs);
      indexes.set(msg.id, index);
    }
    const ok = (await index) !== null;
    // Unreadable: asked again next time.
    if (!ok && indexes.get(msg.id) === index) indexes.delete(msg.id);
    reply({ type: 'loaded', req: msg.req, ok });
    return;
  }
  const index = await indexes.get(msg.id);
  // A turn of the event loop first: cancels already queued (a pan) are read before the work.
  await new Promise((r) => setTimeout(r, 0));
  if (state.canceled.delete(msg.req)) return;
  let bytes: Uint8Array | null = null;
  try {
    const tile = index?.getTile(msg.z, msg.x, msg.y) ?? null;
    bytes = tile
      ? libs.fromGeojsonVt({ [LOCAL_TILE_LAYER]: tile }, { version: 2, extent: EXTENT })
      : null;
  } catch {
    // A tile that cannot be made: empty, the others go on.
  }
  if (!bytes) {
    reply({ type: 'tile', req: msg.req, data: null });
    return;
  }
  // Its own buffer, handed over (not copied) to the page, then to MapLibre's worker.
  const data =
    bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? (bytes.buffer as ArrayBuffer)
      : (bytes.slice().buffer as ArrayBuffer);
  reply({ type: 'tile', req: msg.req, data }, [data]);
}
