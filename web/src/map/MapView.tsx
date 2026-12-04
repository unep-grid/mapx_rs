// SPDX-License-Identifier: GPL-3.0-or-later
// The MapLibre map with the MapX style (web/src/mapx-style, D-14): its own
// lazily loaded chunk (MapLibre, PMTiles), so the shell paints first and the
// gallery never loads it (docs/map.md). Theme and language changes restyle
// the existing map in place.
import 'maplibre-gl/dist/maplibre-gl.css';

import { addProtocol, Map as MaplibreMap, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useContext, useEffect, useRef, useState } from 'react';

import { useI18n } from '@/i18n/context';
import { LOCAL_PROTOCOL, localTilesProtocol } from '@/local-views/protocol';
import { isExpectedDemMiss, MapxStyle } from '@/mapx-style/MapxStyle';
import { registerPmtilesProtocol } from '@/mapx-style/protocol';
import { ThemeContext } from '@/theme/context';

import { attributionsOf } from './attribution';
import { COG_PROTOCOL, createCogTiles } from './cog-protocol';
import { assetBase } from './config';
import { DEFAULT_VIEW, MAX_PITCH, MAX_ZOOM, parseMapHash, withMapHash } from './hash';

declare global {
  interface Window {
    /** The live map, only in the e2e dev server (`vite --mode e2e`) and unit tests. */
    __mapx_map?: MaplibreMap;
    /** Its MapX style, same conditions. */
    __mapx_style?: MapxStyle;
  }
}

// Statically false in any other build: the bundler drops the hook entirely
// (scripts/web-build-check.mts checks the production build).
const TEST_HOOKS = import.meta.env.MODE === 'e2e' || import.meta.env.MODE === 'test';

let workerSet = false;

export interface MapViewProps {
  /** Receives the map and its style once created, and nulls when removed. */
  onMap: (map: MaplibreMap | null, style: MapxStyle | null) => void;
}

export default function MapView({ onMap }: MapViewProps) {
  const { t, language } = useI18n();
  const controller = useContext(ThemeContext);
  const container = useRef<HTMLDivElement>(null);
  const styleRef = useRef<MapxStyle | null>(null);
  const languageRef = useRef(language);
  const [map, setMap] = useState<MaplibreMap | null>(null);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [credits, setCredits] = useState<ReturnType<typeof attributionsOf>>([]);

  // Create the map once per mount; everything else updates it in place.
  useEffect(() => {
    const el = container.current;
    if (!el || !controller) return;
    if (!workerSet) {
      setWorkerUrl(workerUrl);
      // Local views: vector tiles made in a worker (local-views/tiles.ts).
      addProtocol(LOCAL_PROTOCOL, localTilesProtocol);
      // Hosted rasters: tiles coloured in workers (cog-protocol.ts).
      addProtocol(COG_PROTOCOL, createCogTiles());
      workerSet = true;
    }
    registerPmtilesProtocol();
    const mx = new MapxStyle({
      base: assetBase(import.meta.env, window.location.origin),
      theme: controller.getState().theme,
      language: languageRef.current,
    });
    const style = mx.getStyle();
    const start = parseMapHash(window.location.hash) ?? DEFAULT_VIEW;
    let created: MaplibreMap;
    try {
      created = new MaplibreMap({
        container: el,
        style,
        center: [start.lng, start.lat],
        zoom: start.zoom,
        bearing: start.bearing,
        pitch: start.pitch,
        maxZoom: MAX_ZOOM,
        maxPitch: MAX_PITCH,
        // Attribution is drawn by the shell with the interface tokens (below).
        attributionControl: false,
      });
    } catch {
      // No WebGL (old browser, disabled GPU): the shell stays usable.
      queueMicrotask(() => setFailed(true));
      return;
    }
    const m = created;
    styleRef.current = mx;
    void mx.attachMap(m);
    // First full render: 'load', or the first 'idle' (only fired once the
    // style and its tiles are in), whichever MapLibre reports first.
    const markLoaded = () => setLoaded(true);
    m.once('load', markLoaded);
    m.once('idle', markLoaded);
    const updateCredits = () =>
      setCredits(attributionsOf(style, { satellite: mx.getState().satellite }));
    queueMicrotask(updateCredits);
    const unsubscribeStyle = mx.subscribe(updateCredits);

    const unsubscribe = controller.subscribe(({ theme }) => mx.setTheme(theme));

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
        window.history.replaceState(
          window.history.state,
          '',
          `${window.location.pathname}${window.location.search}${hash}`,
        );
      }
    };
    const onHashChange = () => {
      const pos = parseMapHash(window.location.hash);
      if (pos)
        m.jumpTo({
          center: [pos.lng, pos.lat],
          zoom: pos.zoom,
          bearing: pos.bearing,
          pitch: pos.pitch,
        });
    };
    m.on('moveend', onMoveEnd);
    window.addEventListener('hashchange', onHashChange);

    // Terrain tiles are expected to be missing over the sea (Mapterhorn
    // 404): silent. Every other map error is reported, in every build.
    m.on('error', (e) => {
      if (!isExpectedDemMiss(e)) console.warn('map:', e.error?.message ?? e);
    });

    if (TEST_HOOKS) {
      window.__mapx_map = m;
      window.__mapx_style = mx;
    }
    queueMicrotask(() => setMap(m));
    onMap(m, mx);
    return () => {
      unsubscribe();
      unsubscribeStyle();
      window.removeEventListener('hashchange', onHashChange);
      onMap(null, null);
      if (TEST_HOOKS && window.__mapx_map === m) {
        delete window.__mapx_map;
        delete window.__mapx_style;
      }
      mx.detachMap();
      styleRef.current = null;
      m.remove();
    };
  }, [controller, onMap]);

  // Map labels follow the interface language, live.
  useEffect(() => {
    languageRef.current = language;
    styleRef.current?.setLanguage(language);
  }, [language]);

  // Accessible name of the canvas, in the current language.
  const label = t('title_tools_map');
  useEffect(() => {
    map?.getCanvas().setAttribute('aria-label', label);
  }, [map, label]);

  return (
    <div className="absolute inset-0" data-map-state={loaded ? 'loaded' : 'loading'}>
      {/* maplibre-gl.css makes the container position: relative (unlayered CSS beats utilities): size it, do not position it. */}
      <div ref={container} data-slot="map" className="h-full w-full" />
      <p
        data-slot="map-attribution"
        className="absolute end-0 bottom-0 max-w-full truncate bg-surface-transparent px-1.5 text-attribution text-foreground">
        {credits.map((c, i) => (
          <span key={c.href ?? c.text}>
            {i > 0 && ' | '}
            {c.href ? (
              <a
                className="underline-offset-2 hover:underline"
                href={c.href}
                target="_blank"
                rel="noreferrer">
                {c.text}
              </a>
            ) : (
              c.text
            )}
          </span>
        ))}
      </p>
      {failed && (
        <p
          role="alert"
          className="absolute inset-x-0 top-1/2 mx-auto w-fit max-w-sm rounded-lg bg-background p-4 text-body shadow-md">
          {t('app_map_unavailable')}
        </p>
      )}
    </div>
  );
}
