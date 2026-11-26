// SPDX-License-Identifier: MIT
// Ported from mapx-style (https://github.com/unep-grid/mapx-style), Copyright (c) 2026 UNEP/GRID-Geneva; see ./NOTICE.md.
/**
 * Drives the MapX basemap on a MapLibre 6 map: theme colours, label
 * language, boundary set (UN by default), country mask on place labels,
 * hillshade, terrain, satellite and globe. Every change updates layers in
 * place (no setStyle, no reload). Interface colours are not handled here:
 * see `css.ts`.
 *
 * MapLibre 6 adaptations: no RTL text plugin (MapLibre shapes Arabic and
 * bidirectional text itself); DEM read natively; globe via setProjection.
 */
import type { FilterSpecification, Map as MaplibreMap, StyleSpecification } from 'maplibre-gl';

import { maskUrl } from './assets';
import { LABEL_LAYERS, labelExpression } from './language';
import { type LayoutName, type LayoutValue, type PaintName, PLACE_LABEL_LAYERS, resolveLayers, type StyleValue } from './layers';
import { buildStyle, type StyleOptions } from './style';
import { DEFAULT_THEME_ID, getTheme, type Theme, type ThemeId, validateThemeColors } from './themes';

/** The map methods MapxStyle uses: a real MapLibre map, or a test double. */
export type MapLike = Pick<
  MaplibreMap,
  | 'on'
  | 'off'
  | 'once'
  | 'isStyleLoaded'
  | 'getLayer'
  | 'setPaintProperty'
  | 'setLayoutProperty'
  | 'getFilter'
  | 'setFilter'
  | 'setTerrain'
  | 'setProjection'
>;

export const BOUNDARY_TYPES = ['un', 'wmo', 'osm', 'none'] as const;
export type BoundaryType = (typeof BOUNDARY_TYPES)[number];

export const BOUNDARY_LAYERS: Record<Exclude<BoundaryType, 'none'>, readonly string[]> = {
  un: ['boundary_un_1', 'boundary_un_2', 'boundary_un_3', 'boundary_un_4', 'boundary_un_8', 'boundary_un_9', 'boundary_un_6'],
  wmo: ['wmo_borders_line', 'wmo_borders_poly'],
  osm: ['boundary_osm'],
};

export const HILLSHADE_LAYER = 'hillshade';
export const SATELLITE_LAYER = 'satellite';
export const BUILDING_EXTRUSION_LAYER = 'building_extrusion';
export const TERRAIN = { source: 'terrain', exaggeration: 1 } as const;

const DEM_TILE_RE = /https:\/\/tiles\.mapterhorn\.com\/\d+\/\d+\/\d+\.webp/;

/** Mapterhorn answers 404 over the sea: an expected, silent miss. */
export function isExpectedDemMiss(e: unknown): boolean {
  const err = (e ?? {}) as { status?: number; message?: string; error?: { status?: number; message?: string; url?: string } };
  const status = err.status ?? err.error?.status;
  const text = `${err.message ?? ''} ${err.error?.message ?? ''} ${err.error?.url ?? ''}`;
  return (status === 404 || /\b404\b/.test(text)) && DEM_TILE_RE.test(text);
}

export interface MapxStyleOptions extends StyleOptions {
  theme?: ThemeId | Theme;
  language?: string;
  boundary?: BoundaryType;
  /** Hide place labels inside UN member countries' mask (default true, as upstream). */
  mask?: boolean;
  /** Fetch used for the mask GeoJSON (tests). */
  fetch?: typeof fetch;
}

export class MapxStyle {
  private readonly base: string;
  private readonly options: StyleOptions;
  private readonly fetcher: typeof fetch;
  private theme: Theme;
  private language: string;
  private boundary: BoundaryType;
  private maskEnabled: boolean;
  private hillshade = true;
  private satellite = false;
  private terrain = false;
  private globe = false;
  private map: MapLike | null = null;
  private maskGeojson: unknown = null;
  private maskAbort: AbortController | null = null;
  private readonly originalFilters = new Map<string, FilterSpecification | null>();
  private dirty = false;
  private ready: { promise: Promise<void>; resolve: () => void } | null = null;
  private readonly onIdle = () => this.settle();

  constructor({ theme = DEFAULT_THEME_ID, language = 'en', boundary = 'un', mask = true, fetch: f, ...style }: MapxStyleOptions) {
    this.options = style;
    this.base = style.base.replace(/\/+$/, '');
    this.fetcher = f ?? ((...a) => fetch(...a));
    this.theme = typeof theme === 'string' ? getTheme(theme) : theme;
    this.language = language;
    this.boundary = boundary;
    this.maskEnabled = mask;
  }

  /** The style to give `new maplibregl.Map({ style })`. */
  getStyle(): StyleSpecification {
    return buildStyle(this.options);
  }

  // ── Map lifecycle ───────────────────────────────────────────────────────

  /** Links the map and applies the current state once its style is loaded. */
  attachMap(map: MapLike): Promise<void> {
    this.detachMap();
    this.map = map;
    map.on('idle', this.onIdle);
    this.markDirty();
    return new Promise((resolve) => {
      const apply = () => {
        if (this.map !== map) return resolve();
        this.applyLayers();
        this.applyRelief();
        this.applyLanguage();
        this.setBoundaryType(this.boundary);
        if (this.maskEnabled) void this.applyMask();
        resolve();
      };
      if (map.isStyleLoaded()) apply();
      else map.once('style.load', apply);
    });
  }

  detachMap(): void {
    this.maskAbort?.abort();
    this.maskAbort = null;
    this.map?.off('idle', this.onIdle);
    this.map = null;
    this.originalFilters.clear();
    this.settle();
  }

  /** Resolves when the map is idle after the last change (or now, if settled). */
  whenReady(timeoutMs = 20_000): Promise<void> {
    if (!this.dirty || !this.ready) return Promise.resolve();
    const { promise } = this.ready;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('MapxStyle.whenReady timed out')), timeoutMs);
      void promise.then(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  // ── Theme and language ──────────────────────────────────────────────────

  getTheme(): Theme {
    return this.theme;
  }

  /** Applies a theme to the map in place; false when its colours are invalid. */
  setTheme(theme: ThemeId | Theme): boolean {
    const next = typeof theme === 'string' ? getTheme(theme) : theme;
    if (!validateThemeColors(next.colors)) return false;
    this.theme = next;
    this.whenStyle(() => {
      this.applyLayers();
      this.applyRelief();
      this.setBoundaryType(this.boundary);
    });
    return true;
  }

  getLanguage(): string {
    return this.language;
  }

  setLanguage(lang: string): void {
    this.language = lang;
    this.whenStyle(() => this.applyLanguage());
  }

  // ── Boundaries ──────────────────────────────────────────────────────────

  getBoundaryType(): BoundaryType {
    return this.boundary;
  }

  /** Shows one boundary set (UN Geospatial by default); the others are hidden. */
  setBoundaryType(type: BoundaryType): void {
    this.boundary = BOUNDARY_TYPES.includes(type) ? type : 'un';
    const map = this.map;
    if (!map) return;
    this.markDirty();
    const shown = this.boundary === 'none' ? [] : BOUNDARY_LAYERS[this.boundary];
    for (const id of Object.values(BOUNDARY_LAYERS).flat()) {
      if (!map.getLayer(id)) continue;
      map.setLayoutProperty(id, 'visibility', shown.includes(id) ? this.boundaryVisibility(id) : 'none');
    }
  }

  // ── Relief, imagery, projection ─────────────────────────────────────────

  isHillshadeEnabled = (): boolean => this.hillshade;
  setHillshade(on: boolean): void {
    this.hillshade = on;
    this.setVisibility([HILLSHADE_LAYER], on);
  }

  isSatelliteEnabled = (): boolean => this.satellite;
  /** Satellite imagery (EOX Sentinel-2 cloudless); hides the hillshade while on. */
  setSatellite(on: boolean): void {
    this.satellite = on;
    this.setVisibility([SATELLITE_LAYER], on);
    this.setHillshade(!on);
  }

  isTerrainEnabled = (): boolean => this.terrain;
  setTerrain(on: boolean): void {
    this.terrain = on;
    if (!this.map) return;
    this.markDirty();
    this.map.setTerrain(on ? { ...TERRAIN } : null);
  }

  isGlobeEnabled = (): boolean => this.globe;
  setGlobe(on: boolean): void {
    this.globe = on;
    this.whenStyle(() => this.map?.setProjection({ type: on ? 'globe' : 'mercator' }));
  }

  // ── Mask ────────────────────────────────────────────────────────────────

  isMaskEnabled = (): boolean => this.maskEnabled;
  setMask(on: boolean): void {
    this.maskEnabled = on;
    if (!this.map) return;
    if (on) void this.applyMask();
    else this.removeMask();
  }

  // ── Internals ───────────────────────────────────────────────────────────

  private whenStyle(fn: () => void): void {
    const map = this.map;
    if (!map) return;
    this.markDirty();
    if (map.isStyleLoaded()) fn();
    else map.once('style.load', () => this.map === map && fn());
  }

  private markDirty(): void {
    this.dirty = true;
    if (!this.ready) {
      let resolve = () => {};
      const promise = new Promise<void>((r) => (resolve = r));
      this.ready = { promise, resolve };
    }
  }

  private settle(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.ready?.resolve();
    this.ready = null;
  }

  private applyLayers(): void {
    const map = this.map;
    if (!map) return;
    for (const { ids, paint, layout } of resolveLayers(this.theme.colors)) {
      for (const id of ids) {
        if (!map.getLayer(id)) continue;
        for (const [k, v] of Object.entries(paint ?? {}) as [PaintName, StyleValue][]) map.setPaintProperty(id, k, v);
        for (const [k, v] of Object.entries(layout ?? {}) as [LayoutName, LayoutValue][]) map.setLayoutProperty(id, k, v);
      }
    }
  }

  private applyRelief(): void {
    this.setVisibility([HILLSHADE_LAYER], this.hillshade);
    this.setVisibility([SATELLITE_LAYER], this.satellite);
    this.setVisibility([BUILDING_EXTRUSION_LAYER], false);
  }

  private applyLanguage(): void {
    const map = this.map;
    if (!map) return;
    const expr = labelExpression(this.language);
    for (const id of LABEL_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, 'text-field', expr);
  }

  private setVisibility(ids: readonly string[], on: boolean): void {
    const map = this.map;
    if (!map) return;
    this.markDirty();
    for (const id of ids) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  }

  /** A shown boundary layer still follows its theme entry's visibility. */
  private boundaryVisibility(id: string): 'visible' | 'none' {
    const c = this.theme.colors;
    const un = /^boundary_un_(\d+)$/.exec(id);
    if (un) {
      const key = `mx_map_boundary_un_${un[1]}` as keyof typeof c;
      return c[key]?.visibility ?? 'visible';
    }
    return c.mx_map_boundary_un_1.visibility;
  }

  private async applyMask(): Promise<void> {
    const map = this.map;
    if (!map) return;
    this.markDirty();
    if (!this.maskGeojson) {
      this.maskAbort?.abort();
      const abort = new AbortController();
      this.maskAbort = abort;
      try {
        const res = await this.fetcher(maskUrl(this.base), { signal: abort.signal });
        if (!res.ok) return;
        this.maskGeojson = await res.json();
      } catch {
        return; // Offline or aborted: labels stay unmasked.
      } finally {
        if (this.maskAbort === abort) this.maskAbort = null;
      }
    }
    if (this.map !== map || !this.maskEnabled) return;
    for (const id of PLACE_LABEL_LAYERS) {
      if (!map.getLayer(id)) continue;
      if (!this.originalFilters.has(id)) this.originalFilters.set(id, (map.getFilter(id) ?? null) as FilterSpecification | null);
      const base = this.originalFilters.get(id);
      const conditions = Array.isArray(base) && base[0] === 'all' ? base.slice(1) : base ? [base] : [];
      map.setFilter(id, ['all', ...conditions, ['!', ['within', this.maskGeojson]]] as FilterSpecification);
    }
  }

  private removeMask(): void {
    const map = this.map;
    if (!map) return;
    this.markDirty();
    for (const [id, filter] of this.originalFilters) if (map.getLayer(id)) map.setFilter(id, filter);
    this.originalFilters.clear();
  }
}
