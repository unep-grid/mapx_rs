// SPDX-License-Identifier: GPL-3.0-or-later
// The layers of a WMS GetCapabilities document (legacy `wmsGetLayers`):
// named layers with a title and a bounding box (their own or a parent's),
// parents first. Streaming (saxes, ISC: no DTD, no external entities): a
// large document is read in chunks, in a worker (wms.worker.ts), never held
// as a DOM. Only `Name` and `Title` elements directly under a `Layer` count
// (a style's name is not a layer's); a document whose root is not WMS
// capabilities (a service exception, a web page) is refused.
import { SaxesParser } from 'saxes';

export interface WmsLayer {
  name: string;
  title: string;
}

/** At most this many layers are kept (a catalogue server can list thousands). */
export const MAX_LAYERS = 5000;
/** Layers nested deeper are ignored (a real service nests a few levels). */
const MAX_DEPTH = 64;
/** Longer names or titles are not WMS layers MapX can request: skipped. */
const MAX_NAME = 500;
const MAX_TITLE = 1000;

const ROOTS = new Set(['WMS_Capabilities', 'WMT_MS_Capabilities']);
const BOXES = new Set(['BoundingBox', 'LatLonBoundingBox', 'EX_GeographicBoundingBox']);

interface Open {
  name: string;
  title: string;
  /** A box of its own, or of a parent (WMS inheritance). */
  box: boolean;
  /** Complete (closed) and a layer to list. */
  valid: boolean;
  /** Too long to keep: its text is not read further. */
  over: boolean;
}

const local = (tag: string) => tag.slice(tag.indexOf(':') + 1);

export class NotCapabilities extends Error {}

export function createCapabilitiesParser() {
  const parser = new SaxesParser({ xmlns: false });
  // Every layer in opening order (a parent before its children, as legacy).
  const all: Open[] = [];
  const layers: Open[] = [];
  /** Element names from the root, and which of them are layers. */
  const elements: string[] = [];
  let reading: { layer: Open; field: 'name' | 'title' } | null = null;
  let error: Error | null = null;
  const fail = (e: Error) => {
    error ??= e;
  };
  parser.on('opentag', (tag) => {
    const name = local(tag.name);
    if (elements.length === 0 && !ROOTS.has(name)) fail(new NotCapabilities(name));
    const parent = elements.at(-1);
    elements.push(name);
    const top = layers.at(-1);
    if (name === 'Layer') {
      const open: Open = {
        name: '',
        title: '',
        box: Boolean(top?.box),
        valid: false,
        over: layers.length >= MAX_DEPTH,
      };
      layers.push(open);
      if (all.length < MAX_LAYERS * 2 && !open.over) all.push(open);
      return;
    }
    // Direct children of the innermost layer only.
    if (!top || parent !== 'Layer') return;
    if (name === 'Name' && !top.name) reading = { layer: top, field: 'name' };
    else if (name === 'Title' && !top.title) reading = { layer: top, field: 'title' };
    else if (BOXES.has(name)) top.box = true;
  });
  const onText = (text: string) => {
    if (!reading) return;
    const { layer, field } = reading;
    if (layer.over) return;
    layer[field] += text;
    if (layer[field].length > (field === 'name' ? MAX_NAME : MAX_TITLE)) layer.over = true;
  };
  parser.on('text', onText);
  parser.on('cdata', onText);
  parser.on('closetag', (tag) => {
    const name = local(tag.name);
    elements.pop();
    if (name === 'Name' || name === 'Title') {
      reading = null;
      return;
    }
    if (name !== 'Layer') return;
    const top = layers.pop();
    if (!top) return;
    top.name = top.name.trim();
    top.title = top.title.trim();
    top.valid = !top.over && Boolean(top.name && top.title && top.box);
  });
  parser.on('error', fail);
  return {
    write(chunk: string) {
      if (!error) parser.write(chunk);
    },
    /** The layers found; throws when the document is not WMS capabilities XML. */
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
