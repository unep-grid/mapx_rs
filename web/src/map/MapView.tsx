// SPDX-License-Identifier: GPL-3.0-or-later
// The MapLibre map: its own lazily loaded chunk (MapLibre, PMTiles), so the
// shell paints first and the gallery never loads it (docs/map.md).
import 'maplibre-gl/dist/maplibre-gl.css';

import { addProtocol, Map as MaplibreMap, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Protocol } from 'pmtiles';
import { useContext, useEffect, useRef, useState } from 'react';

import { useI18n } from '@/i18n/context';
import { ThemeContext } from '@/theme/context';
import type { MapColors } from '@/theme/tokens';

import { type BasemapConfig, basemapConfig } from './config';
import { DEFAULT_VIEW, MAX_PITCH, MAX_ZOOM, parseMapHash, withMapHash } from './hash';
import { type BasemapStatus, glyphLoader, tolerantPmtiles } from './protocols';
import { basemapStyle, mapPaint } from './style';

declare global {
  interface Window {
    /** The live map, only in the e2e dev server (`vite --mode e2e`) and unit tests. */
    __mapx_map?: MaplibreMap;
  }
}

// Statically false in any other build: the bundler drops the hook entirely
// (scripts/web-build-check.mts checks the production build).
const TEST_HOOKS = import.meta.env.MODE === 'e2e' || import.meta.env.MODE === 'test';

// Protocol handlers are global to MapLibre: register them once per page.
let registered = false;
let reportStatus: (status: BasemapStatus) => void = () => {};

function registerProtocols(config: BasemapConfig): void {
  if (registered) return;
  registered = true;
  setWorkerUrl(workerUrl);
  const pmtiles = new Protocol();
  addProtocol('pmtiles', tolerantPmtiles(pmtiles.tile, (status) => reportStatus(status)));
  addProtocol('mapx-glyphs', glyphLoader(config.glyphs, (url, init) => fetch(url, init)));
}

/** Applies the colours of a theme to the existing layers: no new style, no reload. */
function recolour(map: MaplibreMap, colors: MapColors): void {
  for (const { layer, property, value } of mapPaint(colors)) {
    // The table and the style come from the same code (style.test.ts).
    map.setPaintProperty(layer, property, value);
  }
}

export interface MapViewProps {
  /** Receives the map once created, and null when it is removed. */
  onMap: (map: MaplibreMap | null) => void;
}

export default function MapView({ onMap }: MapViewProps) {
  const { t } = useI18n();
  const controller = useContext(ThemeContext);
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MaplibreMap | null>(null);
  const [failed, setFailed] = useState(false);
  const [basemap, setBasemap] = useState<BasemapStatus | 'loading'>('loading');
  const [loaded, setLoaded] = useState(false);

  // Create the map once per mount; everything else updates it in place.
  useEffect(() => {
    const el = container.current;
    if (!el || !controller) return;
    const config = basemapConfig(import.meta.env, window.location.origin);
    registerProtocols(config);
    const start = parseMapHash(window.location.hash) ?? DEFAULT_VIEW;
    let created: MaplibreMap;
    try {
      created = new MaplibreMap({
        container: el,
        style: basemapStyle(controller.getState().tokens.map, config),
        center: [start.lng, start.lat],
        zoom: start.zoom,
        bearing: start.bearing,
        pitch: start.pitch,
        maxZoom: MAX_ZOOM,
        maxPitch: MAX_PITCH,
        // Attribution is drawn by the shell with tokens (below).
        attributionControl: false,
      });
    } catch {
      // No WebGL (old browser, disabled GPU): the shell stays usable.
      queueMicrotask(() => setFailed(true));
      return;
    }
    const m = created;
    m.once('load', () => setLoaded(true));

    // Theme: recolour once the style is in; a change before that waits.
    let styleReady = false;
    m.once('style.load', () => {
      styleReady = true;
      recolour(m, controller.getState().tokens.map);
    });
    const unsubscribe = controller.subscribe(({ tokens }) => {
      if (styleReady) recolour(m, tokens.map);
    });

    // Position <-> URL hash.
    const onMoveEnd = () => {
      const c = m.getCenter();
      const hash = withMapHash(window.location.hash, {
        zoom: m.getZoom(),
        lat: c.lat,
        lng: c.lng,
        bearing: m.getBearing(),
        pitch: m.getPitch(),
      });
      if (hash !== window.location.hash) {
        window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}${hash}`);
      }
    };
    const onHashChange = () => {
      const pos = parseMapHash(window.location.hash);
      if (pos) m.jumpTo({ center: [pos.lng, pos.lat], zoom: pos.zoom, bearing: pos.bearing, pitch: pos.pitch });
    };
    m.on('moveend', onMoveEnd);
    window.addEventListener('hashchange', onHashChange);

    // A listener keeps MapLibre from logging tile or glyph failures as
    // console errors; the basemap protocols already degrade gracefully.
    m.on('error', (e) => {
      if (import.meta.env.DEV) console.warn('map:', e.error?.message ?? e);
    });

    // Bound only once the map exists: a failed construction never reports.
    const report = (status: BasemapStatus) => setBasemap(status);
    reportStatus = report;
    if (TEST_HOOKS) window.__mapx_map = m;
    queueMicrotask(() => setMap(m));
    onMap(m);
    return () => {
      unsubscribe();
      window.removeEventListener('hashchange', onHashChange);
      onMap(null);
      if (TEST_HOOKS && window.__mapx_map === m) delete window.__mapx_map;
      if (reportStatus === report) reportStatus = () => {};
      m.remove();
    };
  }, [controller, onMap]);

  // Accessible name of the canvas, in the current language.
  const label = t('title_tools_map');
  useEffect(() => {
    map?.getCanvas().setAttribute('aria-label', label);
  }, [map, label]);

  return (
    <div className="absolute inset-0" data-basemap={basemap} data-map-state={loaded ? 'loaded' : 'loading'}>
      {/* maplibre-gl.css makes the container position: relative (unlayered CSS beats utilities): size it, do not position it. */}
      <div ref={container} data-slot="map" className="h-full w-full" />
      <p
        data-slot="map-attribution"
        className="absolute end-0 bottom-0 rounded-ss-md border-s border-t bg-card px-1.5 py-0.5 text-meta text-muted-foreground"
      >
        <a className="text-link underline-offset-2 hover:underline" href="https://www.openstreetmap.org/copyright">
          © OpenStreetMap contributors
        </a>
        {' · '}
        <a className="text-link underline-offset-2 hover:underline" href="https://protomaps.com">
          Protomaps
        </a>
      </p>
      {failed && (
        <p role="alert" className="absolute inset-x-0 top-1/2 mx-auto w-fit max-w-sm rounded-lg border bg-card p-4 text-body">
          {t('app_map_unavailable')}
        </p>
      )}
    </div>
  );
}
