// SPDX-License-Identifier: GPL-3.0-or-later
// Checks a dropped GeoJSON or zipped shapefile off the main thread (legacy
// `mx_helper_map_dragdrop.mxworker.js`): a large file does not freeze the map.
// The page reads the bytes (with progress) and hands them over; it gets back
// a summary and the features as a Blob, never the objects (no large copy on
// the main thread).
import { pack, parseLocalBytes } from './parse';

const scope = globalThis as unknown as {
  onmessage: ((e: MessageEvent<{ name: string; bytes: ArrayBuffer }>) => void) | null;
  postMessage(value: unknown): void;
};

scope.onmessage = (e) => {
  void parseLocalBytes(e.data.name, e.data.bytes).then((r) => scope.postMessage(pack(r)));
};
