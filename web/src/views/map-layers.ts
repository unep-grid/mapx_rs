// SPDX-License-Identifier: GPL-3.0-or-later
// Map layers of active views (docs/views.md): a vector view with a source
// draws its tiles with its legacy style (vector-style.ts) when the project
// gives a tile URL; the other views draw a placeholder, one GeoJSON source
// and a fill plus outline layer from the view extent in a MapX view colour
// (a view without a valid extent draws nothing), recoloured in place on a
// theme switch, like the basemap.
import type { Map as MaplibreMap } from 'maplibre-gl';

import { VIEW_COLORS } from '../theme/view-colors';

import type { ViewItem } from './types';
import { vectorLayers } from './vector-style';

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
  once(type: 'style.load', listener: () => void): unknown;
  off(type: 'style.load', listener: () => void): unknown;
  /** Sprite images (icons, patterns): absent in tests that draw none. */
  hasImage?(id: string): boolean;
  getImage?(id: string): { data: { width: number } } | null | undefined;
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
export const viewLayerIds = (id: string): [fill: string, outline: string] => [`mx-view-fill:${id}`, `mx-view-line:${id}`];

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
    geometry: { type: 'Polygon', coordinates: [[[lng1, lat1], [lng2, lat1], [lng2, lat2], [lng1, lat2], [lng1, lat1]]] },
  };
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
  private placeholders = new Set<string>();
  private tiles: TileUrl | null = null;
  private waiting = false;

  constructor(map: ViewLayerMap, chart: Palette) {
    this.map = map;
    this.chart = chart;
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
    for (const id of [...this.shown.keys()]) this.remove(id);
    this.apply();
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
    this.waiting = false;
    this.wanted = [];
    try {
      if (this.map.getStyle() !== undefined) this.apply();
    } catch {
      // The map was removed first: its layers went with it.
    }
    this.shown.clear();
    this.placeholders.clear();
  }

  private apply(): void {
    if (!this.ready()) return;
    const keep = new Set(this.wanted.map((v) => v.id));
    for (const id of [...this.shown.keys()]) {
      if (!keep.has(id)) this.remove(id);
    }
    for (const view of this.wanted) {
      if (!this.shown.has(view.id)) this.add(view);
    }
  }

  private add(view: ViewItem): void {
    if (view.vector && this.tiles) {
      this.addVector(view, this.tiles);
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
      this.map.addLayer({ id: fill, type: 'fill', source, paint: { 'fill-color': color, 'fill-opacity': 0.12 } }, before);
    }
    if (!this.map.getLayer(outline)) {
      this.map.addLayer({ id: outline, type: 'line', source, paint: { 'line-color': color, 'line-width': 2 } }, before);
    }
    this.shown.set(view.id, viewLayerIds(view.id));
    this.placeholders.add(view.id);
  }

  /** A sprite image of the map: the default sprite, then the patterns sprite (MapX style). */
  private sprite = (name: string): { image: string; width: number } | null => {
    for (const image of [name, `patterns:${name}`]) {
      if (this.map.hasImage?.(image)) return { image, width: this.map.getImage?.(image)?.data.width ?? 64 };
    }
    return null;
  };

  private addVector(view: ViewItem, tiles: TileUrl): void {
    if (!view.vector) return;
    const source = viewSourceId(view.id);
    const { layers } = vectorLayers(view.vector, {
      source,
      sourceLayer: view.id,
      prefix: `mx-view:${view.id}:`,
      sprite: this.sprite,
      fallbackColor: viewColor(view.id, this.chart),
    });
    const before = this.map.getLayer(VIEWS_ANCHOR_LAYER) ? VIEWS_ANCHOR_LAYER : undefined;
    if (!this.map.getSource(source)) {
      this.map.addSource(source, { type: 'vector', tiles: [tiles(view.id)], minzoom: 0, maxzoom: 22, promoteId: 'gid' });
    }
    for (const layer of layers) {
      if (!this.map.getLayer(layer.id)) this.map.addLayer(layer, before);
    }
    this.shown.set(view.id, layers.map((l) => l.id));
  }

  private remove(id: string): void {
    for (const layer of this.shown.get(id) ?? viewLayerIds(id)) {
      if (this.map.getLayer(layer)) this.map.removeLayer(layer);
    }
    const source = viewSourceId(id);
    if (this.map.getSource(source)) this.map.removeSource(source);
    this.shown.delete(id);
    this.placeholders.delete(id);
  }
}
