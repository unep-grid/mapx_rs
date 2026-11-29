// SPDX-License-Identifier: GPL-3.0-or-later
// Reads a dropped GeoJSON or zipped shapefile off the main thread (legacy
// `mx_helper_map_dragdrop.mxworker.js`): a large file does not freeze the map.
import { parseLocalFile } from './parse';

const scope = globalThis as unknown as { onmessage: ((e: MessageEvent<File>) => void) | null; postMessage(value: unknown): void };

scope.onmessage = (e) => {
  void parseLocalFile(e.data).then((r) => scope.postMessage(r));
};
