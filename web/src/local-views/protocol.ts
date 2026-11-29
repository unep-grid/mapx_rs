// SPDX-License-Identifier: GPL-3.0-or-later
// `mxlocal://` for MapLibre (tiles.ts): protocols are global to the page,
// so one tile service, reading the views of the store connected last (the
// app has one). No runtime import of MapLibre here (the views load before
// the map's chunk): MapView registers `localTilesProtocol` with it.
import type { AddProtocolAction } from 'maplibre-gl';

import { createLocalTiles, type LocalTiles } from './tiles';

export { LOCAL_PROTOCOL } from './tiles';

let shared: LocalTiles | null = null;
let dataOf: ((id: string) => Promise<Blob | null>) | null = null;

const service = (): LocalTiles =>
  (shared ??= createLocalTiles((id) => (dataOf ? dataOf(id) : Promise.resolve(null))));

/** The protocol MapView registers (`addProtocol(LOCAL_PROTOCOL, localTilesProtocol)`). */
export const localTilesProtocol: AddProtocolAction = (params, abort) =>
  service().protocol(params, abort);

/** Serves the local views of `data` on the map; returns the function freeing a view's tiles. */
export function connectLocalTiles(
  data: (id: string) => Promise<Blob | null>,
): (id: string) => void {
  dataOf = data;
  return (id) => service().drop(id);
}
