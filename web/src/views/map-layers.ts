// SPDX-License-Identifier: GPL-3.0-or-later
// Map layers of active views (docs/views.md): in a project, a vector view
// draws its tiles with its legacy style (map/vector-style.ts) and a raster
// view its raster tiles (map/raster.ts); a local view (a dropped file) its
// own GeoJSON; the other types draw nothing yet.
// Without a project (the dev fixture) every view draws a placeholder, one GeoJSON source
// and a fill plus outline layer from the view extent in a MapX view colour
// (a view without a valid extent draws nothing), recoloured in place on a
// theme switch, like the basemap.
import type { Map as MaplibreMap } from 'maplibre-gl';

import { VIEW_COLORS } from '../theme/view-colors';

import { filterExpressions, NO_FILTER, type ViewFilterState } from './filters';
import type { ViewItem } from './types';
import type { FilterSpecification, LayerSpecification } from 'maplibre-gl';

import { LOCAL_TILE_LAYER, LOCAL_TILE_MAXZOOM, localTileUrl } from '../local-views/tiles';
import type { GeometryFamily } from '../local-views/types';

import { rasterLayer, rasterSource } from '../map/raster';
import { OPACITY_PROPERTY as OPACITY } from '../map/opacity';
import { vectorLayers, type VectorSpec } from '../map/vector-style';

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

/** Layer ids a local view may draw (the feature popup reads them). */
export const localLayerIds = (id: string): string[] =>
  ['point', 'line', 'fill', 'outline'].map((k) => `mx-view:${id}:${k}`);

/** Layers of a local view: its geometry family in one colour (legacy dropped files drew one colour too). */
export function localLayers(
  id: string,
  geometry: GeometryFamily,
  source: string,
  color: string,
): LayerSpecification[] {
  const p = `mx-view:${id}:`;
  const tiles = { source, 'source-layer': LOCAL_TILE_LAYER };
  switch (geometry) {
    case 'point':
      return [
        {
          id: `${p}point`,
          type: 'circle',
          ...tiles,
          paint: {
            'circle-color': color,
            'circle-radius': 5,
            'circle-stroke-width': 1,
            'circle-stroke-color': color,
            'circle-opacity': 0.8,
          },
        },
      ];
    case 'line':
      return [
        {
          id: `${p}line`,
          type: 'line',
          ...tiles,
          paint: { 'line-color': color, 'line-width': 2, 'line-opacity': 1 },
          layout: { 'line-join': 'round', 'line-cap': 'round' },
        },
      ];
    case 'polygon':
      return [
        {
          id: `${p}fill`,
          type: 'fill',
          ...tiles,
          paint: { 'fill-color': color, 'fill-opacity': 0.5 },
        },
        {
          id: `${p}outline`,
          type: 'line',
          ...tiles,
          paint: { 'line-color': color, 'line-width': 1, 'line-opacity': 1 },
        },
      ];
  }
}

/** Chart colour of a view: stable per id, the same slot in every theme. */
export function viewColor(id: string, chart: Palette): string {
  let h = 0;
  for (const c of id) h = (Math.imul(h, 31) + (c.codePointAt(0) ?? 0)) >>> 0;
  return chart[h % chart.length] ?? VIEW_COLORS.vt;
}

/**
 * Keeps the placeholder layers of the map equal to a list of active views.
 * Calls before the style is in are applied once it is (`style.load`).
 */
export class ViewLayers {
  private readonly map: ViewLayerMap;
  private chart: Palette;
  private wanted: readonly ViewItem[] = [];
  /** Layer ids by shown view (placeholder: fill and outline). */
  private shown = new Map<string, string[]>();
  /** Vector spec last drawn for each shown vector view (re-draws in place when changed). */
  private shownVector = new Map<string, VectorSpec>();
  private placeholders = new Set<string>();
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
  /** Local views on the map now. */
  private readonly localShown = new Set<string>();

  constructor(map: ViewLayerMap, chart: Palette, onLocalHidden: (id: string) => void = () => {}) {
    this.map = map;
    this.chart = chart;
    this.onLocalHidden = onLocalHidden;
  }

  private readonly onStyle = () => {
    this.waiting = false;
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
    const extra = view.vector ? filterExpressions(view.vector, state) : [];
    for (const id of this.shown.get(view.id) ?? []) {
      const base = this.base.get(id);
      if (!base || !this.map.getLayer(id)) continue;
      if (view.vector) {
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
    for (const id of this.placeholders) {
      const color = viewColor(id, chart);
      const [fill, outline] = viewLayerIds(id);
      this.map.setPaintProperty(fill, 'fill-color', color);
      this.map.setPaintProperty(outline, 'line-color', color);
    }
  }

  /** Remove every placeholder; safe when the map is already gone. */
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
    // Their tiles' indexes are freed even when the map went first.
    for (const id of this.localShown) this.onLocalHidden(id);
    this.localShown.clear();
    this.shown.clear();
    this.shownVector.clear();
    this.placeholders.clear();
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
      if (!this.shown.has(view.id)) {
        this.add(view);
      } else if (this.tiles && view.vector && this.shownVector.get(view.id) !== view.vector) {
        this.updateVector(view, this.tiles);
      }
    }
    if (this.missingSprites && !this.retryScheduled) {
      this.retryScheduled = true;
      this.map.once('idle', this.retrySprites);
    }
  }

  private add(view: ViewItem): void {
    // A local view (a dropped file) draws its own data, with or without a project.
    if (view.local) {
      this.addLocal(view);
      if (this.filters.has(view.id)) this.applyFilters(view);
      return;
    }
    if (this.tiles) {
      // A project: vector and raster views draw their data; the other types
      // (story maps, custom code) and views without data draw nothing.
      if (view.vector) this.addVector(view, this.tiles);
      // A view needing the mirror proxy is not drawn (map/raster.ts).
      else if (view.raster && !view.raster.mirror) this.addRaster(view);
      if (this.filters.has(view.id)) this.applyFilters(view);
      return;
    }
    const feature = placeholderFeature(view);
    if (!feature) return;
    const source = viewSourceId(view.id);
    const [fill, outline] = viewLayerIds(view.id);
    const color = viewColor(view.id, this.chart);
    const before = this.map.getLayer(VIEWS_ANCHOR_LAYER) ? VIEWS_ANCHOR_LAYER : undefined;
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
    this.shown.set(view.id, viewLayerIds(view.id));
    this.placeholders.add(view.id);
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
      const usesSprites = view.vector?.rules.some((r) => r.sprite) ?? false;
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
        const firstLayer = nextId ? this.shown.get(nextId)?.[0] : undefined;
        if (firstLayer && this.map.getLayer(firstLayer)) return firstLayer;
      }
    }
    return this.map.getLayer(VIEWS_ANCHOR_LAYER) ? VIEWS_ANCHOR_LAYER : undefined;
  }

  /** Re-draws a vector view's layers in place when its style changed, keeping the tile source and z-order intact. */
  private updateVector(view: ViewItem, tiles: TileUrl): void {
    const before = this.beforeLayerOf(view.id);
    const prev = this.shownVector.get(view.id);
    const next = view.vector;
    const sameTiles =
      prev &&
      next &&
      prev.source === next.source &&
      prev.attribute === next.attribute &&
      prev.names.join('\n') === next.names.join('\n');
    if (!sameTiles) {
      // Other columns or table: the tiles differ, so the source goes too.
      this.remove(view.id);
      this.retried.delete(view.id);
      this.addVector(view, tiles, before);
      if (this.filters.has(view.id)) this.applyFilters(view);
      return;
    }
    for (const layer of this.shown.get(view.id) ?? []) {
      if (this.map.getLayer(layer)) this.map.removeLayer(layer);
      this.base.delete(layer);
    }
    this.retried.delete(view.id);
    this.addVector(view, tiles, before);
    if (this.filters.has(view.id)) this.applyFilters(view);
  }

  private addVector(view: ViewItem, tiles: TileUrl, beforeOverride?: string): void {
    if (!view.vector) return;
    this.shownVector.set(view.id, view.vector);
    const source = viewSourceId(view.id);
    const ctx = {
      source,
      sourceLayer: view.id,
      prefix: `mx-view:${view.id}:`,
      sprite: this.sprite,
      fallbackColor: viewColor(view.id, this.chart),
    };
    const { layers } = vectorLayers(view.vector, ctx);
    const before =
      beforeOverride ?? (this.map.getLayer(VIEWS_ANCHOR_LAYER) ? VIEWS_ANCHOR_LAYER : undefined);
    if (!this.map.getSource(source)) {
      this.map.addSource(source, {
        type: 'vector',
        tiles: [tiles(view.id)],
        minzoom: 0,
        maxzoom: 22,
      });
    }
    const added = this.addLayers(layers, before);
    // A custom style MapLibre refuses (imported data): the rules instead.
    if (view.vector.custom && added.length < layers.length) {
      for (const id of added) this.map.removeLayer(id);
      const fallback = vectorLayers({ ...view.vector, custom: null }, ctx).layers;
      this.shown.set(view.id, this.addLayers(fallback, before));
      return;
    }
    this.shown.set(view.id, added);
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

  private addLocal(view: ViewItem): void {
    if (!view.local) return;
    const source = viewSourceId(view.id);
    const before = this.map.getLayer(VIEWS_ANCHOR_LAYER) ? VIEWS_ANCHOR_LAYER : undefined;
    this.localShown.add(view.id);
    // Vector tiles made in a worker: never the features on the main thread.
    if (!this.map.getSource(source))
      this.map.addSource(source, {
        type: 'vector',
        tiles: [localTileUrl(view.id)],
        minzoom: 0,
        maxzoom: LOCAL_TILE_MAXZOOM,
      });
    this.shown.set(
      view.id,
      this.addLayers(
        localLayers(view.id, view.local.geometry, source, viewColor(view.id, this.chart)),
        before,
      ),
    );
  }

  private addRaster(view: ViewItem): void {
    if (!view.raster) return;
    const source = viewSourceId(view.id);
    const before = this.map.getLayer(VIEWS_ANCHOR_LAYER) ? VIEWS_ANCHOR_LAYER : undefined;
    if (!this.map.getSource(source)) this.map.addSource(source, rasterSource(view.raster));
    this.shown.set(
      view.id,
      this.addLayers([rasterLayer(`mx-view:${view.id}:raster`, source)], before),
    );
  }

  /** Removes a view from the map; `keepIndex`: a local view shown again at once keeps its tiles' index. */
  private remove(id: string, keepIndex = false): void {
    if (this.localShown.delete(id) && !keepIndex) this.onLocalHidden(id);
    for (const layer of this.shown.get(id) ?? viewLayerIds(id)) {
      if (this.map.getLayer(layer)) this.map.removeLayer(layer);
      this.base.delete(layer);
    }
    const source = viewSourceId(id);
    if (this.map.getSource(source)) this.map.removeSource(source);
    this.shown.delete(id);
    this.shownVector.delete(id);
    this.placeholders.delete(id);
  }
}
