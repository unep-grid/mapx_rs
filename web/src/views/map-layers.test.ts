// SPDX-License-Identifier: GPL-3.0-or-later

import { HAND_WRITTEN } from './fixture';
import {
  placeholderFeature,
  tileUrl,
  VIEW_PALETTE,
  viewColor,
  viewLayerIds,
  ViewLayers,
  type ViewLayerMap,
  viewSourceId,
} from './map-layers';
import { decodeViews } from './decode';
import { NO_FILTER } from './filters';
import type { ViewItem } from './types';
import { localViewItem } from '../local-views/store';
import { localLayers } from './view-types/gj';
import { VIEW_TYPE_MODULES } from './view-types';
import type { DrawContext, ViewRenderer } from './view-types/contract';

type Handler = () => void;

/** The part of MapLibre ViewLayers uses, with a style that loads on demand. */
class FakeMap implements ViewLayerMap {
  loaded = true;
  sources = new Map<string, unknown>();
  layers: { id: string; spec: Record<string, unknown>; before?: string }[] = [
    { id: 'background', spec: {} },
    { id: 'mxlayers', spec: {} },
  ];
  paint: [string, string, unknown][] = [];
  handlers = new Map<string, Handler[]>();
  removed = false;

  private check() {
    if (this.removed) throw new Error('map removed');
    if (!this.loaded) throw new Error('Style is not done loading.');
  }
  getStyle() {
    return this.loaded && !this.removed
      ? ({ version: 8, sources: {}, layers: [] } as never)
      : (undefined as never);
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
    if (this.layers.some((l) => (l.spec as { source?: string }).source === id))
      throw new Error('source in use');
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
  moveLayer(id: string, before?: string) {
    this.check();
    const layer = this.layers.find((l) => l.id === id);
    if (!layer) throw new Error(`no layer ${id}`);
    this.layers = this.layers.filter((l) => l !== layer);
    const at = before ? this.layers.findIndex((l) => l.id === before) : this.layers.length;
    this.layers.splice(at, 0, layer);
    return this as never;
  }
  filters = new Map<string, unknown>();
  setFilter(layer: string, filter: unknown) {
    this.check();
    this.filters.set(layer, filter);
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
    this.handlers.set(
      type,
      (this.handlers.get(type) ?? []).filter((h) => h !== fn),
    );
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
const light = VIEW_PALETTE;
const dark = [...VIEW_PALETTE].reverse();

describe('placeholder geometry and colour', () => {
  it('draws the extent of the view as a polygon', () => {
    const f = placeholderFeature({ ...a, extent: { lng1: 1, lat1: 2, lng2: 3, lat2: 4 } });
    expect(f?.geometry).toEqual({
      type: 'Polygon',
      coordinates: [
        [
          [1, 2],
          [3, 2],
          [3, 4],
          [1, 4],
          [1, 2],
        ],
      ],
    });
    expect(f?.properties).toEqual({ id: a.id });
  });

  it('draws nothing without a valid extent', () => {
    expect(placeholderFeature({ ...a, extent: null })).toBeNull();
    const map = new FakeMap();
    const layers = new ViewLayers(map, light);
    expect(() => layers.sync([{ ...a, extent: null }, b])).not.toThrow();
    expect(map.ids()).toEqual(['background', ...viewLayerIds(b.id), 'mxlayers']);
    expect([...map.sources.keys()]).toEqual([viewSourceId(b.id)]);
  });

  it('takes a stable colour per view from the palette', () => {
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
    expect(map.ids()).toEqual([
      'background',
      ...viewLayerIds(a.id),
      ...viewLayerIds(b.id),
      'mxlayers',
    ]);
    expect(viewLayerIds(a.id)).toEqual([`mx-view-fill:${a.id}`, `mx-view-line:${a.id}`]);
    expect(viewSourceId(a.id)).toBe(`mx-view-src:${a.id}`);

    layers.sync([b]);
    expect(map.sources.has(viewSourceId(a.id))).toBe(false);
    expect(map.ids()).toEqual(['background', ...viewLayerIds(b.id), 'mxlayers']);

    // Idempotent.
    layers.sync([b]);
    expect(map.ids()).toEqual(['background', ...viewLayerIds(b.id), 'mxlayers']);
  });

  it('colours layers from the palette and recolours them in place', () => {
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
    const bSpec = map.layers.find((l) => l.id === viewLayerIds(b.id)[0])?.spec as {
      paint: Record<string, unknown>;
    };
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
    const spec = map.layers.find((l) => l.id === viewLayerIds(a.id)[0])?.spec as {
      paint: Record<string, unknown>;
    };
    expect(spec.paint['fill-color']).toBe(viewColor(a.id, dark));
  });

  it('removes everything on dispose, and tolerates a map already removed', () => {
    const map = new FakeMap();
    const layers = new ViewLayers(map, light);
    layers.sync([a, b]);
    layers.dispose();
    expect(map.ids()).toEqual(['background', 'mxlayers']);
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
      expect(map.paint.map(([layer]) => layer).sort()).toEqual(
        [...viewLayerIds('a'), ...viewLayerIds('a-outline')].sort(),
      );
      // Remove one, then the other, in both orders.
      layers.sync([order[1] as ViewItem]);
      expect(map.ids()).toEqual(['background', ...viewLayerIds(order[1]?.id ?? ''), 'mxlayers']);
      expect([...map.sources.keys()]).toEqual([viewSourceId(order[1]?.id ?? '')]);
      layers.sync([]);
      expect(map.ids()).toEqual(['background', 'mxlayers']);
      expect(map.sources.size).toBe(0);
    }
  });
});

describe('ViewLayers with tiles', () => {
  const vector = decodeViews([
    {
      id: 'V1',
      type: 'vt',
      data: {
        source: { layerInfo: { name: 'mx_src' } },
        attribute: { name: 'kind', type: 'string' },
        geometry: { type: 'point' },
        style: {
          rules: [
            {
              value: 'a',
              color: '#ff0000',
              opacity: 1,
              size: 20,
              sprite: 'maki-marker-15',
              label_en: 'A',
            },
          ],
        },
        geometry_extent: null,
      },
    },
    {
      id: 'R1',
      type: 'rt',
      data: { geometry: { extent: { lng1: 0, lat1: 0, lng2: 1, lat2: 1 } } },
    },
  ]);

  it('draws a vector view from the tiles of the project, and no placeholder', () => {
    const map = new FakeMap();
    Object.assign(map, {
      hasImage: (id: string) => id === 'maki-marker-15',
      getImage: () => ({ data: { width: 20 } }),
    });
    const layers = new ViewLayers(map, VIEW_PALETTE);
    layers.setTiles(tileUrl('MX-P', 'http://app.test'));
    layers.sync(vector);
    expect(map.sources.get(viewSourceId('V1'))).toEqual({
      type: 'vector',
      tiles: ['http://app.test/api/projects/MX-P/views/V1/tiles/{z}/{x}/{y}'],
      minzoom: 0,
      maxzoom: 22,
    });
    const ids = map.layers.map((l) => l.id);
    expect(ids).toContain('mx-view:V1:r0:icon');
    // A raster view without tiles, in a project, draws nothing (no placeholder).
    expect(ids).not.toContain(viewLayerIds('R1')[0]);
    // Under the basemap labels.
    expect(ids.indexOf('mx-view:V1:r0:icon')).toBeLessThan(ids.indexOf('mxlayers'));
    // Without a project (fixture), placeholders; the vector layers go.
    layers.setTiles(null);
    expect(map.layers.map((l) => l.id)).not.toContain('mx-view:V1:r0:icon');
    layers.sync([]);
    expect(map.layers.map((l) => l.id)).toEqual(['background', 'mxlayers']);
    expect(map.sources.size).toBe(0);
  });
});

describe('ViewLayers filters', () => {
  it('adds the filters of a view to its layers, scales their opacity, and restores both', () => {
    const map = new FakeMap();
    const layers = new ViewLayers(map, VIEW_PALETTE);
    layers.setTiles(tileUrl('MX-P', 'http://app.test'));
    const [v] = decodeViews([
      {
        id: 'V1',
        type: 'vt',
        data: {
          source: { layerInfo: { name: 'mx_src' } },
          attribute: { name: 'kind', type: 'string' },
          geometry: { type: 'polygon' },
          style: {
            rules: [
              { value: 'a', color: '#ff0000', opacity: 0.5 },
              { value: 'b', color: '#00ff00', opacity: 1 },
            ],
          },
        },
      },
    ]) as [ViewItem];
    layers.sync([v]);
    const fill = 'mx-view:V1:r1:fill';
    const own = (map.layers.find((l) => l.id === fill)?.spec as { filter: unknown }).filter;
    layers.setFilters(new Map([['V1', { ...NO_FILTER, values: ['b'], opacity: 0.5 }]]));
    expect(map.filters.get(fill)).toEqual([
      'all',
      own,
      ['any', ['==', ['to-string', ['get', 'kind']], 'b']],
    ]);
    expect(map.paint).toContainEqual([fill, 'fill-opacity', 0.5]);
    layers.setFilters(new Map());
    expect(map.filters.get(fill)).toEqual(own);
    // A layer without its own opacity goes back to 1.
    expect(map.paint.at(-1)).toEqual(['mx-view:V1:r0:fill', 'fill-opacity', 1]);
    // Filters set before a view is drawn apply when it is.
    layers.sync([]);
    layers.setFilters(new Map([['V1', { ...NO_FILTER, legend: [0] }]]));
    layers.sync([v]);
    expect(map.filters.get(fill)).toEqual([
      'all',
      own,
      ['any', ['all', ['has', 'kind'], ['==', ['get', 'kind'], 'a']]],
    ]);
  });
});

describe('ViewLayers recovery', () => {
  it('falls back to the rules when MapLibre refuses a custom layer, and draws sprites once the atlas is in', () => {
    const map = new FakeMap();
    let atlas = false;
    let idle: (() => void) | null = null;
    Object.assign(map, {
      hasImage: (id: string) => atlas && id === 'maki-marker-15',
      getImage: () => ({ data: { width: 40 }, pixelRatio: 2 }),
      once: (type: string, fn: () => void) => {
        if (type === 'idle') idle = fn;
      },
    });
    const refuse = map.addLayer.bind(map);
    map.addLayer = ((spec: never, before?: string) => {
      if ((spec as { id: string }).id.endsWith('custom'))
        throw new Error('layers.x.paint: unknown property');
      return refuse(spec, before);
    }) as never;
    const [custom] = decodeViews([
      {
        id: 'C',
        type: 'vt',
        data: {
          source: { layerInfo: { name: 's' } },
          attribute: { name: 'k' },
          style: {
            custom: {
              json: JSON.stringify({ enable: true, type: 'fill', paint: { 'circle-radius': 3 } }),
            },
            rules: [{ value: 'a', color: '#ff0000', sprite: 'maki-marker-15', size: 20 }],
          },
        },
      },
    ]);
    if (!custom) throw new Error('view');
    const layers = new ViewLayers(map, VIEW_PALETTE);
    layers.setTiles(tileUrl('P', 'http://app.test'));
    layers.sync([custom]);
    let ids = map.layers.map((l) => l.id);
    expect(ids).not.toContain('mx-view:C:custom');
    expect(ids).toContain('mx-view:C:r0:circle');
    // The atlas arrives: drawn again once, with the icon at its display size.
    atlas = true;
    expect(idle).not.toBeNull();
    (idle as unknown as () => void)();
    ids = map.layers.map((l) => l.id);
    expect(ids).toContain('mx-view:C:r0:icon');
    const icon = map.layers.find((l) => l.id === 'mx-view:C:r0:icon')?.spec as {
      layout: Record<string, unknown>;
    };
    expect(icon.layout['icon-size']).toBe(1);
  });
});

describe('ViewLayers raster views', () => {
  it('draws the raster tiles of a raster view', () => {
    const map = new FakeMap();
    const [rt] = decodeViews([
      {
        id: 'R',
        type: 'rt',
        data: {
          source: { type: 'raster', tiles: ['https://t.example/{z}/{x}/{y}.png'], tileSize: 256 },
        },
      },
    ]);
    if (!rt) throw new Error('view');
    const layers = new ViewLayers(map, VIEW_PALETTE);
    layers.setTiles(tileUrl('P', 'http://app.test'));
    layers.sync([rt]);
    expect(map.sources.get(viewSourceId('R'))).toEqual({
      type: 'raster',
      tiles: ['https://t.example/{z}/{x}/{y}.png'],
      tileSize: 256,
      scheme: 'xyz',
      minzoom: 0,
      maxzoom: 22,
    });
    // A view needing the mirror proxy draws nothing.
    const [mirrored] = decodeViews([
      {
        id: 'M',
        type: 'rt',
        data: { source: { tiles: ['https://t.example/{z}/{x}/{y}.png'], useMirror: true } },
      },
    ]);
    if (!mirrored) throw new Error('view');
    layers.sync([rt, mirrored]);
    expect(map.sources.has(viewSourceId('M'))).toBe(false);
    expect(map.layers.map((l) => l.id)).toEqual(['background', 'mx-view:R:raster', 'mxlayers']);
    layers.sync([]);
    expect(map.sources.size).toBe(0);
  });

  it('re-draws a vector view in place when its style changes without dropping its tile source', () => {
    const map = new FakeMap();
    const [vt] = decodeViews([
      {
        id: 'V1',
        type: 'vt',
        data: {
          source: { layerInfo: { name: 'mx_lakes' } },
          attribute: { name: 'area', type: 'number' },
          geometry: { type: 'polygon' },
          style: {
            rules: [{ value: 'all', color: '#112233', opacity: 0.7 }],
            hideNulls: true,
          },
        },
      },
    ]);
    if (!vt?.vector) throw new Error('vt');
    const layers = new ViewLayers(map, VIEW_PALETTE);
    layers.setTiles(tileUrl('P', 'http://app.test'));
    layers.sync([vt]);
    const sourceBefore = map.sources.get(viewSourceId('V1'));
    expect(sourceBefore).toBeDefined();

    const firstRule = vt.vector.rules[0];
    if (!firstRule) throw new Error('rule');
    const updated = {
      ...vt,
      vector: {
        ...vt.vector,
        rules: [{ ...firstRule, color: '#ff0000' }],
      },
    };
    layers.sync([updated]);
    // Tile source stayed in place (no re-fetch) while layer paint updated.
    expect(map.sources.get(viewSourceId('V1'))).toBe(sourceBefore);
    const fill = map.layers.find((l) => l.id === 'mx-view:V1:all:fill')?.spec as
      { paint?: Record<string, unknown> } | undefined;
    expect(fill?.paint?.['fill-color']).toBe('rgba(255,0,0,0.7)');

    // Another attribute: the tiles carry other columns, so the source is made again.
    layers.sync([{ ...updated, vector: { ...updated.vector, attribute: 'depth' } }]);
    expect(map.sources.get(viewSourceId('V1'))).toBeDefined();
    expect(map.sources.get(viewSourceId('V1'))).not.toBe(sourceBefore);

    // Its source became unusable: what is drawn stays.
    const drawn = map.ids();
    layers.sync([{ ...updated, vector: null }]);
    expect(map.ids()).toEqual(drawn);
  });
});

describe('ViewLayers local views', () => {
  it('draws the data of a dropped file in its view colour (tiles made in a worker), with or without a project, and its opacity', () => {
    const map = new FakeMap();
    const polygon = localViewItem({
      id: 'MX-GJ-POLY',
      project: 'P',
      title: 'Lakes',
      data: {
        geometry: 'polygon',
        extent: [0, 0, 1, 1],
        attributes: [],
        count: 1,
        filename: 'lakes.geojson',
        addedAt: 1,
      },
    });
    const hidden: string[] = [];
    const layers = new ViewLayers(map, VIEW_PALETTE, (id) => hidden.push(id));
    layers.sync([polygon]);
    // Never the features on the page: a vector source on the worker's tiles.
    expect(map.sources.get(viewSourceId('MX-GJ-POLY'))).toEqual({
      type: 'vector',
      tiles: ['mxlocal://MX-GJ-POLY/{z}/{x}/{y}'],
      minzoom: 0,
      maxzoom: 14,
    });
    expect(map.layers[1]?.spec).toMatchObject({ 'source-layer': 'features' });
    expect(map.layers.map((l) => l.id)).toEqual([
      'background',
      'mx-view:MX-GJ-POLY:fill',
      'mx-view:MX-GJ-POLY:outline',
      'mxlayers',
    ]);
    const color = viewColor('MX-GJ-POLY', VIEW_PALETTE);
    expect(map.layers[1]?.spec).toMatchObject({ paint: { 'fill-color': color } });
    // In a project too (no tiles for it), and the opacity of its settings applies.
    layers.setTiles(tileUrl('P', 'http://app.test'));
    expect(map.layers.map((l) => l.id)).toContain('mx-view:MX-GJ-POLY:fill');
    // Added again (in order) with its index kept.
    expect(hidden).toEqual([]);
    layers.setFilters(new Map([['MX-GJ-POLY', { ...NO_FILTER, opacity: 0.5 }]]));
    expect(map.paint).toContainEqual(['mx-view:MX-GJ-POLY:fill', 'fill-opacity', 0.25]);
    layers.sync([]);
    expect(map.sources.size).toBe(0);
    // Off the map: its tiles' index is freed.
    expect(hidden).toEqual(['MX-GJ-POLY']);
    expect(localLayers('x', 'point', 's', 'c').map((l) => l.type)).toEqual(['circle']);
    expect(localLayers('x', 'line', 's', 'c').map((l) => l.type)).toEqual(['line']);
  });
});

describe('ViewLayers with a custom renderer (view-types/contract.ts)', () => {
  /** A type whose renderer holds something outside the map (as a zartigl layer will). */
  const lifecycle = () => {
    const log: string[] = [];
    const renderer: ViewRenderer = {
      specOf: (view) => view.raster,
      add(view, ctx) {
        log.push(`add ${view.id}`);
        if (!ctx.map.getSource(ctx.source))
          ctx.map.addSource(ctx.source, {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          });
        const layers = ctx.addLayers([
          { id: `mx-view:${view.id}:custom`, type: 'fill', source: ctx.source },
        ]);
        return {
          layers,
          spec: view.raster,
          dispose: (keep) => log.push(`dispose ${view.id} ${keep}`),
        };
      },
      update: () => 'all',
    };
    const modules = { ...VIEW_TYPE_MODULES, rt: { ...VIEW_TYPE_MODULES.rt, renderer } };
    return { log, modules };
  };
  const view = (raster: ViewItem['raster']): ViewItem => ({ ...a, type: 'rt', raster });
  const spec = (tile: string): ViewItem['raster'] =>
    ({
      tiles: [tile],
      tileSize: 256,
      legend: null,
      legendTitle: {},
      bounds: null,
      mirror: false,
    }) as never;

  it('draws through the registry, disposes on removal, keeps on a project switch, and draws a changed payload again', () => {
    const map = new FakeMap();
    const { log, modules } = lifecycle();
    const layers = new ViewLayers(map, light, undefined, modules);
    layers.setTiles(tileUrl('P', 'https://app'));
    const v1 = view(spec('a'));
    layers.sync([v1]);
    expect(map.ids()).toEqual(['background', `mx-view:${a.id}:custom`, 'mxlayers']);
    layers.sync([v1]);
    expect(log).toEqual([`add ${a.id}`]);
    layers.sync([view(spec('b'))]);
    expect(log).toEqual([`add ${a.id}`, `dispose ${a.id} false`, `add ${a.id}`]);
    layers.setTiles(tileUrl('Q', 'https://app'));
    expect(log.slice(3)).toEqual([`dispose ${a.id} true`, `add ${a.id}`]);
    layers.sync([]);
    expect(log.slice(5)).toEqual([`dispose ${a.id} false`]);
    expect(map.ids()).toEqual(['background', 'mxlayers']);
    expect(map.sources.size).toBe(0);
  });

  it('tracks a payload the renderer applied itself, so going back is applied too', () => {
    const map = new FakeMap();
    const { log, modules } = lifecycle();
    const applying = {
      ...modules,
      rt: {
        ...modules.rt,
        renderer: {
          ...(modules.rt.renderer as ViewRenderer),
          update: (_prev: unknown, v: ViewItem) => {
            log.push(`apply ${v.raster?.tiles[0]}`);
            return 'applied' as const;
          },
        },
      },
    };
    const layers = new ViewLayers(map, light, undefined, applying);
    layers.setTiles(tileUrl('P', 'https://app'));
    const stored = view(spec('a'));
    layers.sync([stored]);
    layers.sync([view(spec('b'))]);
    layers.sync([stored]);
    expect(log).toEqual([`add ${a.id}`, 'apply b', 'apply a']);
  });

  it('puts layers added late back at the place of their view in the order', () => {
    const map = new FakeMap();
    const { modules } = lifecycle();
    let place: (() => void) | null = null;
    const late = {
      ...modules,
      rt: {
        ...modules.rt,
        renderer: {
          ...(modules.rt.renderer as ViewRenderer),
          // Its layer comes later, on top (as an engine that loads first).
          add: (v: ViewItem, ctx: DrawContext) => {
            if (v.id !== a.id)
              return {
                layers: ctx.addLayers([{ id: `mx-view:${v.id}:next`, type: 'background' }]),
                spec: v.raster,
              };
            place = ctx.placed;
            return { layers: [`mx-view:${v.id}:late`], spec: v.raster };
          },
        },
      },
    };
    const layers = new ViewLayers(map, light, undefined, late);
    layers.setTiles(tileUrl('P', 'https://app'));
    const next = { ...view(spec('b')), id: 'MX-NEXT' };
    layers.sync([view(spec('a')), next]);
    map.addLayer({ id: `mx-view:${a.id}:late` } as never);
    expect(map.ids().slice(-1)).toEqual([`mx-view:${a.id}:late`]);
    (place as (() => void) | null)?.();
    expect(map.ids()).toEqual([
      'background',
      `mx-view:${a.id}:late`,
      'mx-view:MX-NEXT:next',
      'mxlayers',
    ]);
  });

  it('disposes what views hold even when the map went first', () => {
    const map = new FakeMap();
    const { log, modules } = lifecycle();
    const layers = new ViewLayers(map, light, undefined, modules);
    layers.setTiles(tileUrl('P', 'https://app'));
    layers.sync([view(spec('a'))]);
    map.removed = true;
    expect(() => layers.dispose()).not.toThrow();
    expect(log).toEqual([`add ${a.id}`, `dispose ${a.id} false`]);
  });

  it('reorders already-drawn MapLibre layers when the view order changes', () => {
    const map = new FakeMap();
    const { modules } = lifecycle();
    const layers = new ViewLayers(map, light, undefined, modules);
    layers.setTiles(tileUrl('P', 'https://app'));
    const first = view(spec('a'));
    const second = { ...view(spec('b')), id: 'MX-SECOND' };
    layers.sync([first, second]);
    expect(map.ids()).toEqual([
      'background',
      `mx-view:${first.id}:custom`,
      'mx-view:MX-SECOND:custom',
      'mxlayers',
    ]);
    // Reorder: second under first (first on top).
    layers.sync([second, first]);
    expect(map.ids()).toEqual([
      'background',
      'mx-view:MX-SECOND:custom',
      `mx-view:${first.id}:custom`,
      'mxlayers',
    ]);
  });
});
