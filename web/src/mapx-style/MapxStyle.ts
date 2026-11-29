// SPDX-License-Identifier: MIT
// Ported from mapx-style (https://github.com/unep-grid/mapx-style), Copyright (c) 2026 UNEP/GRID-Geneva; see ./NOTICE.md.
/**
 * Drives the MapX basemap on a MapLibre 6 map: theme colours, label
 * language, boundary set (UN by default), country mask on place labels,
 * hillshade, terrain, satellite and globe. Every change updates layers in
 * place (no setStyle, no reload). Interface colours are not handled here:
 * see `css.ts`.
 *
 * State lives here, not in the map: changes made before the style has
 * loaded are applied when it does, and a reattached map gets the full state.
 *
 * MapLibre 6 adaptations: no RTL text plugin (MapLibre shapes Arabic and
 * bidirectional text itself); DEM read natively; globe via setProjection.
 */
import type { FilterSpecification, Map as MaplibreMap, StyleSpecification } from 'maplibre-gl';

import { maskUrl } from './assets';
import { LABEL_LAYERS, labelExpression } from './language';
import {
  type LayoutName,
  type LayoutValue,
  type PaintName,
  PLACE_LABEL_LAYERS,
  resolveLayers,
  type StyleValue,
} from './layers';
import { buildStyle, type StyleOptions } from './style';
import {
  DEFAULT_THEME_ID,
  getTheme,
  type Theme,
  type ThemeId,
  validateThemeColors,
} from './themes';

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
  | 'triggerRepaint'
>;

/** Mask layer of the highlighted countries; the world code highlights nothing. */
const COUNTRY_MASK_LAYER = 'country-code';
const WORLD_CODE = 'WLD';

export const BOUNDARY_TYPES = ['un', 'wmo', 'osm', 'none'] as const;
export type BoundaryType = (typeof BOUNDARY_TYPES)[number];

export const BOUNDARY_LAYERS: Record<Exclude<BoundaryType, 'none'>, readonly string[]> = {
  un: [
    'boundary_un_1',
    'boundary_un_2',
    'boundary_un_3',
    'boundary_un_4',
    'boundary_un_8',
    'boundary_un_9',
    'boundary_un_6',
  ],
  wmo: ['wmo_borders_line', 'wmo_borders_poly'],
  osm: ['boundary_osm'],
};

export const HILLSHADE_LAYER = 'hillshade';
export const SATELLITE_LAYER = 'satellite';
export const BUILDING_EXTRUSION_LAYER = 'building_extrusion';
export const TERRAIN = { source: 'terrain', exaggeration: 1 } as const;

const DEM_TILE_RE = /^https:\/\/tiles\.mapterhorn\.com\/\d+\/\d+\/\d+\.webp$/;
const DEM_TILE_IN_TEXT = /https:\/\/tiles\.mapterhorn\.com\/\d+\/\d+\/\d+\.webp/;

/**
 * Mapterhorn answers 404 over the sea: an expected, silent miss. Only a
 * Mapterhorn tile with HTTP status 404 qualifies; the status, when given,
 * decides (a 500 is never expected).
 */
export function isExpectedDemMiss(e: unknown): boolean {
  const err = (e ?? {}) as {
    status?: number;
    message?: string;
    url?: string;
    error?: { status?: number; message?: string; url?: string };
  };
  const status = err.error?.status ?? err.status;
  const url = err.error?.url ?? err.url;
  const text = `${err.message ?? ''} ${err.error?.message ?? ''}`;
  const isDem = url ? DEM_TILE_RE.test(url) : DEM_TILE_IN_TEXT.test(text);
  if (!isDem) return false;
  if (status !== undefined) return status === 404;
  return /\(404\)|\b404\b/.test(text);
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

/** Basemap options a caller may need to reflect (attribution, controls). */
export interface MapxStyleState {
  themeId: ThemeId;
  language: string;
  boundary: BoundaryType;
  satellite: boolean;
  hillshade: boolean;
  terrain: boolean;
  globe: boolean;
  mask: boolean;
}

interface Attachment {
  map: MapLike;
  /** The initial style.load has been handled: changes now apply at once. */
  ready: boolean;
  cancel: () => void;
}

export class MapxStyle {
  private readonly base: string;
  private readonly options: StyleOptions;
  private readonly fetcher: typeof fetch;
  private theme: Theme;
  private language: string;
  private boundary: BoundaryType;
  private maskEnabled: boolean;
  /** Countries of the project to highlight (ISO 3166 alpha-3); empty: none. */
  private highlighted: readonly string[] = [];
  /** The mask layer holds a highlight filter. */
  private maskFiltered = false;
  private hillshade = true;
  private satellite = false;
  private terrain = false;
  private globe = false;
  private att: Attachment | null = null;
  private maskGeojson: unknown = null;
  private maskAbort: AbortController | null = null;
  private maskPending = 0;
  private readonly originalFilters = new Map<string, FilterSpecification | null>();
  private dirty = false;
  private ready: { promise: Promise<void>; resolve: () => void } | null = null;
  private readonly listeners = new Set<(state: MapxStyleState) => void>();
  private snapshot: Readonly<MapxStyleState> | null = null;
  private readonly onIdle = () => this.settle();

  constructor({
    theme = DEFAULT_THEME_ID,
    language = 'en',
    boundary = 'un',
    mask = true,
    fetch: f,
    ...style
  }: MapxStyleOptions) {
    this.options = style;
    this.base = style.base.replace(/\/+$/, '');
    this.fetcher = f ?? ((...a) => fetch(...a));
    this.theme = ownTheme(theme);
    this.language = language;
    this.boundary = BOUNDARY_TYPES.includes(boundary) ? boundary : 'un';
    this.maskEnabled = mask;
  }

  /** The style to give `new maplibregl.Map({ style })`. */
  getStyle(): StyleSpecification {
    return buildStyle(this.options);
  }

  /** The current options; the same object until something changes (React stores). */
  getState(): Readonly<MapxStyleState> {
    this.snapshot ??= this.readState();
    return this.snapshot;
  }

  private readState(): Readonly<MapxStyleState> {
    return Object.freeze({
      themeId: this.theme.id,
      language: this.language,
      boundary: this.boundary,
      satellite: this.satellite,
      hillshade: this.hillshade,
      terrain: this.terrain,
      globe: this.globe,
      mask: this.maskEnabled,
    });
  }

  /** Listen to option changes (satellite, globe, …); returns the unsubscribe function. */
  subscribe(listener: (state: MapxStyleState) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  // ── Map lifecycle ───────────────────────────────────────────────────────

  /**
   * Links the map and applies the whole state once its style has loaded.
   * Resolves then, or when the map is detached first.
   */
  attachMap(map: MapLike): Promise<void> {
    this.detachMap();
    return new Promise((resolve) => {
      const att: Attachment = { map, ready: false, cancel: () => {} };
      const apply = () => {
        if (this.att !== att) return resolve();
        att.ready = true;
        this.applyAll();
        resolve();
      };
      att.cancel = () => {
        map.off('style.load', apply);
        resolve();
      };
      this.att = att;
      map.on('idle', this.onIdle);
      this.markDirty();
      if (map.isStyleLoaded()) apply();
      else map.once('style.load', apply);
    });
  }

  /** Unlinks the map; pending work is dropped and whenReady() settles. */
  detachMap(): void {
    const att = this.att;
    this.att = null;
    this.maskAbort?.abort();
    this.maskAbort = null;
    this.originalFilters.clear();
    if (att) {
      att.map.off('idle', this.onIdle);
      att.cancel();
    }
    this.maskPending = 0;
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
    const next = ownTheme(theme);
    if (!validateThemeColors(next.colors)) return false;
    this.theme = next;
    this.whenStyle(() => {
      this.applyLayers();
      this.applyHighlight();
      this.applyRelief();
      this.applyBoundaries();
    });
    this.emit();
    return true;
  }

  getLanguage(): string {
    return this.language;
  }

  setLanguage(lang: string): void {
    this.language = lang;
    this.whenStyle(() => this.applyLanguage());
    this.emit();
  }

  // ── Boundaries ──────────────────────────────────────────────────────────

  getBoundaryType(): BoundaryType {
    return this.boundary;
  }

  /** Shows one boundary set (UN Geospatial by default); the others are hidden. */
  setBoundaryType(type: BoundaryType): void {
    this.boundary = BOUNDARY_TYPES.includes(type) ? type : 'un';
    this.whenStyle(() => this.applyBoundaries());
    this.emit();
  }

  // ── Relief, imagery, projection ─────────────────────────────────────────

  isHillshadeEnabled = (): boolean => this.hillshade;
  setHillshade(on: boolean): void {
    this.hillshade = on;
    this.whenStyle(() => this.applyRelief());
    this.emit();
  }

  isSatelliteEnabled = (): boolean => this.satellite;
  /** Satellite imagery (EOX Sentinel-2 cloudless); hides the hillshade while on. */
  setSatellite(on: boolean): void {
    this.satellite = on;
    this.hillshade = !on;
    this.whenStyle(() => this.applyRelief());
    this.emit();
  }

  isTerrainEnabled = (): boolean => this.terrain;
  setTerrain(on: boolean): void {
    this.terrain = on;
    this.whenStyle(() => this.applyTerrain());
    this.emit();
  }

  isGlobeEnabled = (): boolean => this.globe;
  setGlobe(on: boolean): void {
    this.globe = on;
    this.whenStyle(() => this.applyProjection());
    this.emit();
  }

  // ── Mask ────────────────────────────────────────────────────────────────

  isMaskEnabled = (): boolean => this.maskEnabled;
  setMask(on: boolean): void {
    this.maskEnabled = on;
    if (!on) {
      this.maskAbort?.abort();
      this.maskAbort = null;
    }
    this.whenStyle(() => (on ? void this.applyMask() : this.removeMask()));
    this.emit();
  }

  // ── Highlighted countries ───────────────────────────────────────────────

  /**
   * Highlights a project's countries by masking every other one (layer
   * `country-code`, the theme's mask colour), as legacy MapX: no code, or
   * the world code `WLD`, masks nothing.
   */
  setCountryHighlight(codes: readonly string[]): void {
    this.highlighted = [...new Set(codes.map((c) => c.toUpperCase()))];
    this.whenStyle(() => this.applyHighlight());
  }

  getCountryHighlight = (): readonly string[] => this.highlighted;

  // ── Internals ───────────────────────────────────────────────────────────

  /** Runs `fn` now when the style has loaded; otherwise the load applies the whole state. */
  private whenStyle(fn: () => void): void {
    const att = this.att;
    if (!att) return;
    this.markDirty();
    if (att.ready) fn();
  }

  private applyAll(): void {
    this.applyLayers();
    this.applyHighlight();
    this.applyRelief();
    this.applyLanguage();
    this.applyBoundaries();
    this.applyTerrain();
    this.applyProjection();
    if (this.maskEnabled) void this.applyMask();
  }

  private emit(): void {
    this.snapshot = null;
    const state = this.getState();
    for (const l of this.listeners) l(state);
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
    if (!this.dirty || this.maskPending > 0) return;
    this.dirty = false;
    this.ready?.resolve();
    this.ready = null;
  }

  private applyLayers(): void {
    const map = this.att?.map;
    if (!map) return;
    for (const { ids, paint, layout } of resolveLayers(this.theme.colors)) {
      for (const id of ids) {
        if (!map.getLayer(id)) continue;
        for (const [k, v] of Object.entries(paint ?? {}) as [PaintName, StyleValue][])
          map.setPaintProperty(id, k, v);
        for (const [k, v] of Object.entries(layout ?? {}) as [LayoutName, LayoutValue][])
          map.setLayoutProperty(id, k, v);
      }
    }
  }

  private applyRelief(): void {
    this.setVisibility([HILLSHADE_LAYER], this.hillshade);
    this.setVisibility([SATELLITE_LAYER], this.satellite);
    this.setVisibility([BUILDING_EXTRUSION_LAYER], false);
  }

  private applyTerrain(): void {
    this.att?.map.setTerrain(this.terrain ? { ...TERRAIN } : null);
  }

  private applyProjection(): void {
    this.att?.map.setProjection({ type: this.globe ? 'globe' : 'mercator' });
  }

  private applyLanguage(): void {
    const map = this.att?.map;
    if (!map) return;
    const expr = labelExpression(this.language);
    for (const id of LABEL_LAYERS)
      if (map.getLayer(id)) map.setLayoutProperty(id, 'text-field', expr);
  }

  private applyBoundaries(): void {
    const map = this.att?.map;
    if (!map) return;
    const shown = this.boundary === 'none' ? [] : BOUNDARY_LAYERS[this.boundary];
    for (const id of Object.values(BOUNDARY_LAYERS).flat()) {
      if (!map.getLayer(id)) continue;
      map.setLayoutProperty(
        id,
        'visibility',
        shown.includes(id) ? this.boundaryVisibility(id) : 'none',
      );
    }
  }

  private applyHighlight(): void {
    const map = this.att?.map;
    if (!map?.getLayer(COUNTRY_MASK_LAYER)) return;
    const active = this.highlighted.length > 0 && !this.highlighted.includes(WORLD_CODE);
    // The filter first, so the world is never masked for a frame.
    if (active) {
      const codes = [...this.highlighted];
      map.setFilter(COUNTRY_MASK_LAYER, [
        'any',
        ['==', ['get', 'iso3code'], ''],
        ['!', ['in', ['get', 'iso3code'], ['literal', codes]]],
      ]);
      this.maskFiltered = true;
    } else if (this.maskFiltered) {
      // No filter of a previous project left behind (legacy resets it too).
      map.setFilter(COUNTRY_MASK_LAYER, ['any']);
      this.maskFiltered = false;
    }
    map.setLayoutProperty(COUNTRY_MASK_LAYER, 'visibility', active ? 'visible' : 'none');
  }

  private setVisibility(ids: readonly string[], on: boolean): void {
    const map = this.att?.map;
    if (!map) return;
    for (const id of ids)
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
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

  /** Fetches the mask once, then filters the place labels; whenReady() waits for it. */
  private async applyMask(): Promise<void> {
    const att = this.att;
    if (!att) return;
    this.maskPending += 1;
    try {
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
      if (this.att !== att || !this.maskEnabled) return;
      const map = att.map;
      for (const id of PLACE_LABEL_LAYERS) {
        if (!map.getLayer(id)) continue;
        if (!this.originalFilters.has(id))
          this.originalFilters.set(id, (map.getFilter(id) ?? null) as FilterSpecification | null);
        const base = this.originalFilters.get(id);
        const conditions =
          Array.isArray(base) && base[0] === 'all' ? base.slice(1) : base ? [base] : [];
        map.setFilter(id, [
          'all',
          ...conditions,
          ['!', ['within', this.maskGeojson]],
        ] as FilterSpecification);
      }
    } finally {
      if (this.att === att) {
        this.maskPending = Math.max(0, this.maskPending - 1);
        this.markDirty();
        // A render follows, then idle settles whenReady().
        att.map.triggerRepaint();
      }
    }
  }

  private removeMask(): void {
    const map = this.att?.map;
    if (!map) return;
    for (const [id, filter] of this.originalFilters)
      if (map.getLayer(id)) map.setFilter(id, filter);
    this.originalFilters.clear();
  }
}

/** A built-in theme by id, or a private copy of a custom theme (callers keep theirs). */
function ownTheme(theme: ThemeId | Theme): Theme {
  return typeof theme === 'string' ? getTheme(theme) : (structuredClone(theme) as Theme);
}
