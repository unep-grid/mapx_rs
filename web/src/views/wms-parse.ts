// SPDX-License-Identifier: GPL-3.0-or-later
// The layers of a WMS GetCapabilities document (legacy `wmsGetLayers`):
// named layers with a title and a bounding box (their own or a parent's),
// in document order. Streaming (saxes, ISC): a large document is read in
// chunks, in a worker (wms.worker.ts), never held as a DOM.
import { SaxesParser } from 'saxes';

export interface WmsLayer {
  name: string;
  title: string;
}

/** At most this many layers are kept (a catalogue server can list thousands). */
export const MAX_LAYERS = 5000;

interface Open {
  name: string;
  title: string;
  box: boolean;
  /** Complete (closed) and a layer to list. */
  valid: boolean;
  /** The child element whose text is read (`Name`, `Title`), if any. */
  reading: 'name' | 'title' | null;
}

const local = (tag: string) => tag.slice(tag.indexOf(':') + 1);
const BOXES = new Set(['BoundingBox', 'LatLonBoundingBox', 'EX_GeographicBoundingBox']);

export function createCapabilitiesParser() {
  const parser = new SaxesParser({ xmlns: false });
  // Every layer in opening order (a parent before its children, as legacy).
  const all: Open[] = [];
  const stack: Open[] = [];
  let error: Error | null = null;
  parser.on('opentag', (tag) => {
    const name = local(tag.name);
    if (name === 'Layer') {
      const open: Open = { name: '', title: '', box: false, valid: false, reading: null };
      // Past the cap a layer is still followed (its close tag), not kept.
      stack.push(open);
      if (all.length < MAX_LAYERS * 2) all.push(open);
      return;
    }
    const top = stack.at(-1);
    if (!top) return;
    // Direct children of the innermost layer only.
    if (name === 'Name' && !top.name) top.reading = 'name';
    else if (name === 'Title' && !top.title) top.reading = 'title';
    else if (BOXES.has(name)) top.box = true;
  });
  parser.on('text', (text) => {
    const top = stack.at(-1);
    if (top?.reading) top[top.reading] += text;
  });
  parser.on('cdata', (text) => {
    const top = stack.at(-1);
    if (top?.reading) top[top.reading] += text;
  });
  parser.on('closetag', (tag) => {
    const name = local(tag.name);
    const top = stack.at(-1);
    if (!top) return;
    if (name === 'Name' || name === 'Title') {
      top.reading = null;
      return;
    }
    if (name !== 'Layer') return;
    stack.pop();
    const box = top.box || stack.some((s) => s.box);
    top.name = top.name.trim();
    top.title = top.title.trim();
    top.valid = Boolean(top.name && top.title && box);
  });
  parser.on('error', (e) => {
    error ??= e;
  });
  return {
    write(chunk: string) {
      if (!error) parser.write(chunk);
    },
    /** The layers found; throws when the document is not XML. */
    close(): WmsLayer[] {
      if (!error) parser.close();
      if (error) throw error;
      return all
        .filter((l) => l.valid)
        .slice(0, MAX_LAYERS)
        .map((l) => ({ name: l.name, title: l.title }));
    },
  };
}

/** A whole document at once (tests, small answers). */
export function parseCapabilities(xml: string): WmsLayer[] {
  const p = createCapabilitiesParser();
  p.write(xml);
  return p.close();
}
