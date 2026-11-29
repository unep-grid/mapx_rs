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
    const header = /charset=["']?([\w-]+)/i.exec(res.headers.get('content-type') ?? '')?.[1];
    let decoder: TextDecoder | null = null;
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
      // The encoding declared by the answer, else by the document, else UTF-8.
      decoder ??= decoderFor(header ?? declared(value));
      if (!decoder) {
        await reader.cancel();
        return { ok: false, error: 'not_wms' };
      }
      parser.write(decoder.decode(value, { stream: true }));
    }
    if (decoder) parser.write(decoder.decode());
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

/** The `encoding` of an XML declaration at the start of the document, if any. */
function declared(first: Uint8Array): string | undefined {
  const head = new TextDecoder('latin1').decode(first.subarray(0, 200));
  return /^\s*<\?xml[^>]*\bencoding\s*=\s*["']([\w-]+)["']/.exec(head)?.[1];
}

/** A decoder for a label the browser knows (UTF-8 by default); null for an unknown one. */
function decoderFor(label: string | undefined): TextDecoder | null {
  try {
    return new TextDecoder(label ?? 'utf-8');
  } catch {
    return null;
  }
}
