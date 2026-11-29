// SPDX-License-Identifier: GPL-3.0-or-later
// Reads a WMS GetCapabilities document off the page (wms.ts, wms-fetch.ts):
// only the light list of layers is posted back.
import { readCapabilities } from './wms-fetch';

self.onmessage = async (e: MessageEvent<{ url: string }>) => {
  self.postMessage(await readCapabilities(e.data.url));
};
