// SPDX-License-Identifier: GPL-3.0-or-later
// Map layers of active views (docs/views.md): in a project, each view is
// drawn by the renderer of its type (view-types/): a vector view its tiles
// with its legacy style, a raster view its raster tiles, a local view (a
// dropped file) its own data; types without a renderer draw nothing yet.
// Without a project (the dev fixture) every view but a local one draws a
// placeholder, one GeoJSON source and a fill plus outline layer from the
// view extent in a MapX view colour (a view without a valid extent draws
// nothing), recoloured in place on a theme switch, like the basemap.
import type { FilterSpecification, LayerSpecification, Map as MaplibreMap } from 'maplibre-gl';

import { VIEW_COLORS } from '../theme/view-colors';
import { OPACITY_PROPERTY as OPACITY } from '../map/opacity';

import { NO_FILTER, type ViewFilterState } from './filters';
import type { ViewItem } from './types';
import type { DrawContext, Drawn, ViewTypeModule } from './view-types/contract';
import { VIEW_TYPE_MODULES } from './view-types';

/**
 * The map methods used here, narrowed to what this module calls (a fake
 * implements it in tests; MapLibre's Map is assignable to it).
 */
export interface ViewLayerMap {
  /** Undefined until the style has loaded. */
  getStyle(): unknown;
  addSource(id: string, source: Parameters<MaplibreMap['addSource']>[1]): unknown;
  getSource(id: string): unknown;
  removeSource(id: string): unknown;
  addLayer(layer: Parameters<MaplibreMap['addLayer']>[0], beforeId?: string): unknown;
  getLayer(id: string): unknown;
  removeLayer(id: string): unknown;
  moveLayer(id: string, beforeId?: string): unknown;
  setPaintProperty(layer: string, name: string, value: unknown): unknown;
  setFilter(layer: string, filter: FilterSpecification | null): unknown;
  once(type: 'style.load' | 'idle', listener: () => void): unknown;
  off(type: 'style.load' | 'idle', listener: () => void): unknown;
  /** Sprite images (icons, patterns): absent in tests that draw none. */
  hasImage?(id: string): boolean;
  getImage?(id: string): { data: { width: number }; pixelRatio?: number } | null | undefined;
}

/** Tile URL template of a vector view, or null (no project: placeholders). */
export type TileUrl = (viewId: string) => string;

/** Tile URL template of the views of `project` (docs/views.md, "Tiles"). */
export const tileUrl =
  (project: string, origin = window.location.origin): TileUrl =>
  (view) =>
    `${origin}/api/projects/${encodeURIComponent(project)}/views/${encodeURIComponent(view)}/tiles/{z}/{x}/{y}`;

/** Views go under the basemap labels, at the MapX style anchor layer (web/src/mapx-style/style.ts). */
const VIEWS_ANCHOR_LAYER = 'mxlayers';

/** MapX view type colours, theme-independent (theme/view-colors.ts). */
export const VIEW_PALETTE: Palette = Object.values(VIEW_COLORS);

export type Palette = readonly string[];

// One prefix per kind, ended by a colon: no view id can make one kind's id
// equal another's (`a` and `a-outline` would collide with plain suffixes).
export const viewSourceId = (id: string): string => `mx-view-src:${id}`;
/** Fill layer, then outline layer. */
export const viewLayerIds = (id: string): [fill: string, outline: string] => [
  `mx-view-fill:${id}`,
  `mx-view-line:${id}`,
];

export interface PlaceholderFeature {
  type: 'Feature';
  properties: { id: string };
  geometry: { type: 'Polygon'; coordinates: [number, number][][] };
}

/** The view extent as a polygon; null without an extent (decode.ts validated it). */
export function placeholderFeature(view: ViewItem): PlaceholderFeature | null {
  if (!view.extent) return null;
  const { lng1, lat1, lng2, lat2 } = view.extent;
  return {
    type: 'Feature',
    properties: { id: view.id },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [lng1, lat1],
          [lng2, lat1],
          [lng2, lat2],
          [lng1, lat2],
          [lng1, lat1],
        ],
      ],
    },
  };
}
/** Chart colour of a view: stable per id, the same slot in every theme. */
export function viewColor(id: string, chart: Palette): string {
  let h = 0;
  for (const c of id) h = (Math.imul(h, 31) + (c.codePointAt(0) ?? 0)) >>> 0;
  return chart[h % chart.length] ?? VIEW_COLORS.vt;
}

/** A view on the map: what its renderer drew, or its placeholder. */
interface Shown extends Drawn {
  readonly placeholder: boolean;
}

/** Modules by type: the registry, or a test double. */
export type ViewTypeModules = Readonly<Record<ViewItem['type'], ViewTypeModule>>;

/**
 * Keeps the layers of the map equal to a list of active views, each drawn by
 * the renderer of its type. Calls before the style is in are applied once
 * it is (`style.load`).
 */
export class ViewLayers {
  private readonly map: ViewLayerMap;
  private chart: Palette;
  private wanted: readonly ViewItem[] = [];
  /** Views on the map, by id. */
  private shown = new Map<string, Shown>();
  /** Last arranged z-order of shown view ids (bottom to top). */
  private order: readonly string[] = [];
  private tiles: TileUrl | null = null;
  /** Filters and opacity of the views (filter-store.ts). */
  private filters: ReadonlyMap<string, ViewFilterState> = new Map();
  /** Own filter and opacity of each drawn layer: filters are added to them. */
  private base = new Map<
    string,
    { filter: FilterSpecification | null; opacity: string | null; value: unknown }
  >();
  private waiting = false;

  /** A local view left the map: its tiles' index is freed (local-views/tiles.ts). */
  private readonly onLocalHidden: (id: string) => void;
  private readonly modules: ViewTypeModules;

  constructor(
    map: ViewLayerMap,
    chart: Palette,
    onLocalHidden: (id: string) => void = () => {},
    modules: ViewTypeModules = VIEW_TYPE_MODULES,
  ) {
    this.map = map;
    this.chart = chart;
    this.onLocalHidden = onLocalHidden;
    this.modules = modules;
  }

  private readonly onStyle = () => {
    this.waiting = false;
    this.order = [];
    this.apply();
  };

  private ready(): boolean {
    if (this.map.getStyle() !== undefined) return true;
    if (!this.waiting) {
      this.waiting = true;
      this.map.once('style.load', this.onStyle);
    }
    return false;
  }

  private renderer(view: ViewItem) {
    return this.modules[view.type]?.renderer ?? null;
  }

  /** Show exactly `views`, in this order of addition. */
  sync(views: readonly ViewItem[]): void {
    this.wanted = views;
    this.apply();
  }

  /** The tile URL of the current project; views shown again with it. */
  setTiles(tiles: TileUrl | null): void {
    if (tiles === this.tiles) return;
    this.tiles = tiles;
    if (!this.ready()) return;
    // All added again, in order; local views keep their index (not built again).
    for (const id of [...this.shown.keys()]) this.remove(id, true);
    this.order = [];
    this.apply();
  }

  /** Filters and opacity of the views; applied to the drawn ones. */
  setFilters(filters: ReadonlyMap<string, ViewFilterState>): void {
    const before = this.filters;
    this.filters = filters;
    if (!this.ready()) return;
    for (const view of this.wanted) {
      if ((before.get(view.id) ?? NO_FILTER) !== (filters.get(view.id) ?? NO_FILTER))
        this.applyFilters(view);
    }
  }

  /** Adds the filters of a view to the own filter of its layers, and scales their opacity. */
  private applyFilters(view: ViewItem): void {
    const state = this.filters.get(view.id) ?? NO_FILTER;
    const shown = this.shown.get(view.id);
    const renderer = shown?.placeholder ? null : this.renderer(view);
    const extra = renderer?.filters?.(view, state) ?? [];
    for (const id of shown?.layers ?? []) {
      const base = this.base.get(id);
      if (!base || !this.map.getLayer(id)) continue;
      if (renderer?.filters) {
        const own = base.filter ? [base.filter] : [];
        this.map.setFilter(
          id,
          extra.length === 0 ? base.filter : (['all', ...own, ...extra] as FilterSpecification),
        );
      }
      // An opacity that is an expression (a custom style) is kept: it cannot be scaled as a whole.
      if (base.opacity && (base.value === undefined || typeof base.value === 'number')) {
        const own = typeof base.value === 'number' ? base.value : 1;
        this.map.setPaintProperty(
          id,
          base.opacity,
          state.opacity === 1 ? own : own * state.opacity,
        );
      }
    }
  }

  recolour(chart: Palette): void {
    this.chart = chart;
    if (!this.ready()) return;
    for (const [id, shown] of this.shown) {
      if (!shown.placeholder) continue;
      const color = viewColor(id, chart);
      const [fill, outline] = viewLayerIds(id);
      this.map.setPaintProperty(fill, 'fill-color', color);
      this.map.setPaintProperty(outline, 'line-color', color);
    }
  }

  /** Remove every view; safe when the map is already gone. */
  dispose(): void {
    if (this.waiting) this.map.off('style.load', this.onStyle);
    if (this.retryScheduled) this.map.off('idle', this.retrySprites);
    this.retryScheduled = false;
    this.waiting = false;
    this.wanted = [];
    try {
      if (this.map.getStyle() !== undefined) this.apply();
    } catch {
      // The map was removed first: its layers went with it.
    }
    // What the views hold outside the map (a local view's tiles' index) is freed even when the map went first.
    for (const shown of this.shown.values()) shown.dispose?.(false);
    this.shown.clear();
    this.base.clear();
    this.retried.clear();
  }

  private apply(): void {
    if (!this.ready()) return;
    const keep = new Set(this.wanted.map((v) => v.id));
    for (const id of [...this.shown.keys()]) {
      if (!keep.has(id)) this.remove(id);
    }
    this.missingSprites = false;
    for (const view of this.wanted) {
      const shown = this.shown.get(view.id);
      if (!shown) {
        this.add(view);
        continue;
      }
      const renderer = this.renderer(view);
      if (
        !shown.placeholder &&
        this.tiles &&
        renderer?.update &&
        renderer.specOf(view) !== shown.spec
      )
        this.update(view, shown);
    }
    this.arrange();
    if (this.missingSprites && !this.retryScheduled) {
      this.retryScheduled = true;
      this.map.once('idle', this.retrySprites);
    }
  }

  /** Keeps drawn views' MapLibre layer z-order aligned with `this.wanted` (bottom to top). */
  private arrange(): void {
    const next = this.wanted.filter((v) => this.shown.has(v.id)).map((v) => v.id);
    if (next.length === this.order.length && next.every((id, i) => id === this.order[i])) return;
    if (typeof this.map.moveLayer === 'function') {
      let before = this.anchor();
      for (let i = next.length - 1; i >= 0; i--) {
        const id = next[i];
        const shown = id ? this.shown.get(id) : undefined;
        if (!shown) continue;
        for (const layer of shown.layers) {
          if (layer !== before && this.map.getLayer(layer)) this.map.moveLayer(layer, before);
        }
        const first = shown.layers.find((l) => this.map.getLayer(l));
        if (first) before = first;
      }
    }
    this.order = next;
  }

  private anchor(): string | undefined {
    return this.map.getLayer(VIEWS_ANCHOR_LAYER) ? VIEWS_ANCHOR_LAYER : undefined;
  }

  private add(view: ViewItem): void {
    const renderer = this.renderer(view);
    // In a project every type draws through its renderer; a local view (a dropped file) also without one.
    if (renderer?.local || this.tiles) {
      if (!renderer) return;
      this.draw(view, this.anchor());
      if (this.filters.has(view.id)) this.applyFilters(view);
      return;
    }
    const feature = placeholderFeature(view);
    if (!feature) return;
    const source = viewSourceId(view.id);
    const [fill, outline] = viewLayerIds(view.id);
    const color = viewColor(view.id, this.chart);
    const before = this.anchor();
    if (!this.map.getSource(source)) this.map.addSource(source, { type: 'geojson', data: feature });
    if (!this.map.getLayer(fill)) {
      this.map.addLayer(
        { id: fill, type: 'fill', source, paint: { 'fill-color': color, 'fill-opacity': 0.12 } },
        before,
      );
    }
    if (!this.map.getLayer(outline)) {
      this.map.addLayer(
        { id: outline, type: 'line', source, paint: { 'line-color': color, 'line-width': 2 } },
        before,
      );
    }
    this.shown.set(view.id, { layers: viewLayerIds(view.id), spec: null, placeholder: true });
  }

  /** Draws a view with the renderer of its type, its layers under `before`. */
  private draw(view: ViewItem, before: string | undefined): void {
    const renderer = this.renderer(view);
    if (!renderer) return;
    const ctx: DrawContext = {
      map: this.map,
      source: viewSourceId(view.id),
      tiles: this.tiles,
      color: viewColor(view.id, this.chart),
      sprite: this.sprite,
      before,
      addLayers: (layers, under = before) => this.addLayers(layers, under),
      removeLayer: (id) => {
        if (this.map.getLayer(id)) this.map.removeLayer(id);
        this.base.delete(id);
      },
      setBaseOpacity: (id, value) => {
        const base = this.base.get(id);
        if (!base?.opacity || !this.map.getLayer(id)) return;
        base.value = value;
        const factor = this.filters.get(view.id)?.opacity ?? 1;
        this.map.setPaintProperty(id, base.opacity, factor === 1 ? value : value * factor);
      },
      placed: () => this.place(view.id),
      onLocalHidden: this.onLocalHidden,
    };
    const drawn = renderer.add(view, ctx);
    if (drawn) this.shown.set(view.id, { ...drawn, placeholder: false });
  }

  /** A sprite image of the map: the default sprite, then the patterns sprite (MapX style). */
  private sprite = (name: string): { image: string; width: number } | null => {
    for (const image of [name, `patterns:${name}`]) {
      if (this.map.hasImage?.(image)) {
        const img = this.map.getImage?.(image);
        // Display width: a @2x atlas holds images twice as wide.
        return { image, width: img ? img.data.width / (img.pixelRatio ?? 1) : 64 };
      }
    }
    this.missingSprites = true;
    return null;
  };

  /**
   * A sprite was missing when a view was drawn: the atlases may arrive after
   * the style. Such views are drawn once more when the map is next idle
   * (once: a name no atlas has stays missing).
   */
  private missingSprites = false;
  private retried = new Set<string>();
  private retryScheduled = false;

  private readonly retrySprites = () => {
    this.retryScheduled = false;
    if (!this.ready()) return;
    for (const view of this.wanted) {
      const usesSprites = this.renderer(view)?.usesSprites?.(view) ?? false;
      if (!usesSprites || this.retried.has(view.id) || !this.shown.has(view.id)) continue;
      this.retried.add(view.id);
      this.remove(view.id);
      this.add(view);
    }
  };

  /** First layer id of the next shown view after `id`, or `VIEWS_ANCHOR_LAYER` (keeps z-order on live style update). */
  private beforeLayerOf(id: string): string | undefined {
    const idx = this.wanted.findIndex((v) => v.id === id);
    if (idx >= 0) {
      for (let i = idx + 1; i < this.wanted.length; i++) {
        const nextId = this.wanted[i]?.id;
        const firstLayer = nextId ? this.shown.get(nextId)?.layers[0] : undefined;
        if (firstLayer && this.map.getLayer(firstLayer)) return firstLayer;
      }
    }
    return this.anchor();
  }

  /** Puts the layers of a shown view (some added late, by an engine) back at its place in the order. */
  private place(id: string): void {
    const shown = this.shown.get(id);
    if (!shown || !this.ready()) return;
    const before = this.beforeLayerOf(id);
    for (const layer of shown.layers)
      if (layer !== before && this.map.getLayer(layer)) this.map.moveLayer(layer, before);
  }

  /** Draws a shown view again after its payload changed, at its place in the order. */
  private update(view: ViewItem, shown: Shown): void {
    const renderer = this.renderer(view);
    if (!renderer?.update) return;
    const how = renderer.update(shown.spec, view);
    if (how === 'keep') return;
    if (how === 'applied') {
      // Drawn as it is now: going back to the last payload is a change again.
      this.shown.set(view.id, { ...shown, spec: renderer.specOf(view) });
      return;
    }
    const before = this.beforeLayerOf(view.id);
    if (how === 'all') {
      this.remove(view.id);
    } else {
      // Its layers only: the source (and what it holds) stays.
      for (const layer of shown.layers) {
        if (this.map.getLayer(layer)) this.map.removeLayer(layer);
        this.base.delete(layer);
      }
      this.shown.delete(view.id);
    }
    this.retried.delete(view.id);
    this.draw(view, before);
    if (this.filters.has(view.id)) this.applyFilters(view);
  }

  /** Adds the layers MapLibre accepts (it reports and skips an invalid one); their ids. */
  private addLayers(layers: readonly LayerSpecification[], before: string | undefined): string[] {
    const added: string[] = [];
    for (const layer of layers) {
      if (!this.map.getLayer(layer.id)) {
        try {
          this.map.addLayer(layer, before);
        } catch {
          continue;
        }
      }
      if (this.map.getLayer(layer.id)) {
        added.push(layer.id);
        const opacity = OPACITY[layer.type] ?? null;
        const paint = ('paint' in layer ? layer.paint : undefined) as
          Record<string, unknown> | undefined;
        this.base.set(layer.id, {
          filter: ('filter' in layer ? layer.filter : undefined) ?? null,
          opacity,
          value: opacity ? paint?.[opacity] : undefined,
        });
      }
    }
    return added;
  }

  /** Removes a view from the map; `keep`: it is drawn again at once (a local view keeps its tiles' index). */
  private remove(id: string, keep = false): void {
    const shown = this.shown.get(id);
    this.shown.delete(id);
    shown?.dispose?.(keep);
    for (const layer of shown?.layers ?? viewLayerIds(id)) {
      if (this.map.getLayer(layer)) this.map.removeLayer(layer);
      this.base.delete(layer);
    }
    const source = viewSourceId(id);
    if (this.map.getSource(source)) this.map.removeSource(source);
  }
}
