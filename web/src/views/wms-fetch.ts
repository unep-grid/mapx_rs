// SPDX-License-Identifier: GPL-3.0-or-later
// Fetches a WMS GetCapabilities document and lists its layers (run in
// wms.worker.ts, off the page): streamed and decoded in chunks, at most
// MAX_BYTES and TIMEOUT_MS (legacy `maxByteFetch`, 20 s). No credentials and
// no referrer go with the request.
import { createCapabilitiesParser } from './wms-parse';
import type { LayersResult } from './wms';

export const MAX_BYTES = 20 * 1024 * 1024;
const TIMEOUT_MS = 20_000;

export async function readCapabilities(
  url: string,
  fetchFn: typeof fetch = (...a) => fetch(...a),
  maxBytes = MAX_BYTES,
): Promise<LayersResult> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const res = await fetchFn(url, {
      signal: abort.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (!res.ok || !res.body) return { ok: false, error: 'network' };
    const parser = createCapabilitiesParser();
    const decoder = new TextDecoder();
    const reader = res.body.getReader();
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        return { ok: false, error: 'too_large' };
      }
      parser.write(decoder.decode(value, { stream: true }));
    }
    parser.write(decoder.decode());
    try {
      return { ok: true, layers: parser.close() };
    } catch {
      return { ok: false, error: 'not_wms' };
    }
  } catch {
    return { ok: false, error: abort.signal.aborted ? 'timeout' : 'network' };
  } finally {
    clearTimeout(timer);
  }
}
