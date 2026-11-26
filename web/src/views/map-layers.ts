// SPDX-License-Identifier: GPL-3.0-or-later
// Placeholder map layers of active views (docs/views.md): one GeoJSON source
// and a fill plus outline layer per view, drawn from its extent in a MapX
// view colour; a view without a valid extent draws nothing. Recoloured in place on a theme switch, like the basemap. Real view
// layers (tiles, styles) replace this in M4.
import type { Map as MaplibreMap } from 'maplibre-gl';

import { VIEW_COLORS } from '../theme/view-colors';

import type { ViewItem } from './types';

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
}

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
  private shown = new Set<string>();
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

  recolour(chart: Palette): void {
    this.chart = chart;
    if (!this.ready()) return;
    for (const id of this.shown) {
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
  }

  private apply(): void {
    if (!this.ready()) return;
    const keep = new Set(this.wanted.map((v) => v.id));
    for (const id of [...this.shown]) {
      if (!keep.has(id)) this.remove(id);
    }
    for (const view of this.wanted) {
      if (!this.shown.has(view.id)) this.add(view);
    }
  }

  private add(view: ViewItem): void {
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
    this.shown.add(view.id);
  }

  private remove(id: string): void {
    for (const layer of viewLayerIds(id)) {
      if (this.map.getLayer(layer)) this.map.removeLayer(layer);
    }
    const source = viewSourceId(id);
    if (this.map.getSource(source)) this.map.removeSource(source);
    this.shown.delete(id);
  }
}
