// SPDX-License-Identifier: GPL-3.0-or-later
import { themes } from '@/theme/tokens';

import { HAND_WRITTEN } from './fixture';
import { placeholderFeature, viewColor, viewLayerIds, ViewLayers, type ViewLayerMap, viewSourceId } from './map-layers';
import { decodeViews } from './decode';
import type { ViewItem } from './types';

type Handler = () => void;

/** The part of MapLibre ViewLayers uses, with a style that loads on demand. */
class FakeMap implements ViewLayerMap {
  loaded = true;
  sources = new Map<string, unknown>();
  layers: { id: string; spec: Record<string, unknown>; before?: string }[] = [{ id: 'background', spec: {} }, { id: 'water-label', spec: {} }];
  paint: [string, string, unknown][] = [];
  handlers = new Map<string, Handler[]>();
  removed = false;

  private check() {
    if (this.removed) throw new Error('map removed');
    if (!this.loaded) throw new Error('Style is not done loading.');
  }
  getStyle() {
    return this.loaded && !this.removed ? ({ version: 8, sources: {}, layers: [] } as never) : (undefined as never);
  }
  addSource(id: string, spec: unknown) {
    this.check();
    if (this.sources.has(id)) throw new Error(`source ${id} exists`);
    this.sources.set(id, spec);
    return this as never;
  }
  getSource(id: string) {
    this.check();
    return this.sources.get(id) as never;
  }
  removeSource(id: string) {
    this.check();
    if (this.layers.some((l) => (l.spec as { source?: string }).source === id)) throw new Error('source in use');
    this.sources.delete(id);
    return this as never;
  }
  addLayer(spec: never, before?: string) {
    this.check();
    const s = spec as { id: string };
    if (this.layers.some((l) => l.id === s.id)) throw new Error(`layer ${s.id} exists`);
    const at = before ? this.layers.findIndex((l) => l.id === before) : this.layers.length;
    this.layers.splice(at, 0, { id: s.id, spec, before });
    return this as never;
  }
  getLayer(id: string) {
    this.check();
    return this.layers.find((l) => l.id === id) as never;
  }
  removeLayer(id: string) {
    this.check();
    this.layers = this.layers.filter((l) => l.id !== id);
    return this as never;
  }
  setPaintProperty(layer: string, prop: string, value: unknown) {
    this.check();
    this.paint.push([layer, prop, value]);
    return this as never;
  }
  once(type: string, fn: Handler) {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), fn]);
    return this as never;
  }
  off(type: string, fn: Handler) {
    this.handlers.set(type, (this.handlers.get(type) ?? []).filter((h) => h !== fn));
    return this as never;
  }
  fire(type: string) {
    const list = this.handlers.get(type) ?? [];
    this.handlers.set(type, []);
    for (const fn of list) fn();
  }
  ids() {
    return this.layers.map((l) => l.id);
  }
}

const [a, b] = decodeViews(HAND_WRITTEN) as [ViewItem, ViewItem];
const light = themes.light.chart;
const dark = themes.dark.chart;

describe('placeholder geometry and colour', () => {
  it('draws the extent of the view as a polygon', () => {
    const f = placeholderFeature({ ...a, extent: { lng1: 1, lat1: 2, lng2: 3, lat2: 4 } });
    expect(f?.geometry).toEqual({ type: 'Polygon', coordinates: [[[1, 2], [3, 2], [3, 4], [1, 4], [1, 2]]] });
    expect(f?.properties).toEqual({ id: a.id });
  });

  it('draws nothing without a valid extent', () => {
    expect(placeholderFeature({ ...a, extent: null })).toBeNull();
    const map = new FakeMap();
    const layers = new ViewLayers(map, light);
    expect(() => layers.sync([{ ...a, extent: null }, b])).not.toThrow();
    expect(map.ids()).toEqual(['background', ...viewLayerIds(b.id), 'water-label']);
    expect([...map.sources.keys()]).toEqual([viewSourceId(b.id)]);
  });

  it('takes a stable chart colour per view, from the given theme', () => {
    expect(viewColor(a.id, light)).toBe(viewColor(a.id, light));
    expect(light).toContain(viewColor(a.id, light));
    expect(dark.indexOf(viewColor(a.id, dark))).toBe(light.indexOf(viewColor(a.id, light)));
  });
});

describe('ViewLayers', () => {
  it('adds a source and layers per active view below the labels, and removes them', () => {
    const map = new FakeMap();
    const layers = new ViewLayers(map, light);
    layers.sync([a, b]);
    expect(map.sources.has(viewSourceId(a.id))).toBe(true);
    expect(map.ids()).toEqual(['background', ...viewLayerIds(a.id), ...viewLayerIds(b.id), 'water-label']);
    expect(viewLayerIds(a.id)).toEqual([`mx-view-fill:${a.id}`, `mx-view-line:${a.id}`]);
    expect(viewSourceId(a.id)).toBe(`mx-view-src:${a.id}`);

    layers.sync([b]);
    expect(map.sources.has(viewSourceId(a.id))).toBe(false);
    expect(map.ids()).toEqual(['background', ...viewLayerIds(b.id), 'water-label']);

    // Idempotent.
    layers.sync([b]);
    expect(map.ids()).toEqual(['background', ...viewLayerIds(b.id), 'water-label']);
  });

  it('colours layers from the chart tokens and recolours them in place', () => {
    const map = new FakeMap();
    const layers = new ViewLayers(map, light);
    layers.sync([a]);
    const [fill, line] = viewLayerIds(a.id);
    const spec = map.layers.find((l) => l.id === fill)?.spec as { paint: Record<string, unknown> };
    expect(spec.paint['fill-color']).toBe(viewColor(a.id, light));

    layers.recolour(dark);
    expect(map.paint).toEqual([
      [fill, 'fill-color', viewColor(a.id, dark)],
      [line, 'line-color', viewColor(a.id, dark)],
    ]);
    // Later additions use the new colours.
    layers.sync([a, b]);
    const bSpec = map.layers.find((l) => l.id === viewLayerIds(b.id)[0])?.spec as { paint: Record<string, unknown> };
    expect(bSpec.paint['fill-color']).toBe(viewColor(b.id, dark));
  });

  it('waits for the style before adding anything', () => {
    const map = new FakeMap();
    map.loaded = false;
    const layers = new ViewLayers(map, light);
    layers.sync([a]);
    layers.recolour(dark);
    expect(map.sources.size).toBe(0);
    map.loaded = true;
    map.fire('style.load');
    expect(map.ids()).toContain(viewLayerIds(a.id)[0]);
    const spec = map.layers.find((l) => l.id === viewLayerIds(a.id)[0])?.spec as { paint: Record<string, unknown> };
    expect(spec.paint['fill-color']).toBe(viewColor(a.id, dark));
  });

  it('removes everything on dispose, and tolerates a map already removed', () => {
    const map = new FakeMap();
    const layers = new ViewLayers(map, light);
    layers.sync([a, b]);
    layers.dispose();
    expect(map.ids()).toEqual(['background', 'water-label']);
    expect(map.sources.size).toBe(0);

    const gone = new FakeMap();
    const other = new ViewLayers(gone, light);
    other.sync([a]);
    gone.removed = true;
    expect(() => other.dispose()).not.toThrow();

    const pending = new FakeMap();
    pending.loaded = false;
    const waiting = new ViewLayers(pending, light);
    waiting.sync([a]);
    waiting.dispose();
    expect(pending.handlers.get('style.load')).toEqual([]);
  });
  it("keeps views whose ids extend one another apart ('a', 'a-outline')", () => {
    const one = { ...a, id: 'a' };
    const two = { ...a, id: 'a-outline' };
    const all = [one, two].flatMap((v) => [viewSourceId(v.id), ...viewLayerIds(v.id)]);
    expect(new Set(all).size).toBe(6);
    for (const order of [
      [one, two],
      [two, one],
    ]) {
      const map = new FakeMap();
      const layers = new ViewLayers(map, light);
      layers.sync([one, two]);
      expect(map.layers).toHaveLength(6);
      expect(map.sources.size).toBe(2);
      layers.recolour(dark);
      expect(map.paint.map(([layer]) => layer).sort()).toEqual([...viewLayerIds('a'), ...viewLayerIds('a-outline')].sort());
      // Remove one, then the other, in both orders.
      layers.sync([order[1] as ViewItem]);
      expect(map.ids()).toEqual(['background', ...viewLayerIds(order[1]?.id ?? ''), 'water-label']);
      expect([...map.sources.keys()]).toEqual([viewSourceId(order[1]?.id ?? '')]);
      layers.sync([]);
      expect(map.ids()).toEqual(['background', 'water-label']);
      expect(map.sources.size).toBe(0);
    }
  });
});
