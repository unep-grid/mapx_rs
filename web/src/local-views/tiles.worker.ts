// SPDX-License-Identifier: GPL-3.0-or-later
// Vector tiles of the shown local views, made off the main thread
// (tiles.ts): the view's Blob is read and parsed here, indexed with
// geojson-vt (as MapLibre does for its GeoJSON sources) and each tile
// encoded as a PBF the page passes on to MapLibre's worker as is.
import { GeoJSONVT } from '@maplibre/geojson-vt';
import { fromGeojsonVt } from '@maplibre/vt-pbf';

import { handleTileMessage, type TileState } from './tile-index';

const scope = globalThis as unknown as {
  onmessage: ((e: MessageEvent) => void) | null;
  postMessage(value: unknown, transfer?: Transferable[]): void;
};

const state: TileState = { indexes: new Map(), canceled: new Set() };

scope.onmessage = (e) => {
  void handleTileMessage(state, e.data, (reply, transfer) => scope.postMessage(reply, transfer), {
    GeoJSONVT,
    fromGeojsonVt,
  });
};
