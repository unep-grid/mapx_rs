// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Live MapxStyle + MapLibre preview for /gallery (replaces the legacy
 * mapx-style preview app). Lazily mounted inside the Themes & Map section so
 * theme switches restyle both the UI and the basemap together in place.
 */
import 'maplibre-gl/dist/maplibre-gl.css';

import { Map as MaplibreMap, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useContext, useEffect, useRef, useState } from 'react';

import { assetBase } from '@/map/config';
import { MapxStyle } from '@/mapx-style/MapxStyle';
import { registerPmtilesProtocol } from '@/mapx-style/protocol';
import { ThemeContext } from '@/theme/context';

let workerConfigured = false;

export default function MapStylePreview() {
  const controller = useContext(ThemeContext);
  const container = useRef<HTMLDivElement>(null);
  const styleRef = useRef<MapxStyle | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = container.current;
    if (!el || !controller) return;
    if (!workerConfigured) {
      setWorkerUrl(workerUrl);
      workerConfigured = true;
    }
    registerPmtilesProtocol();
    const mx = new MapxStyle({
      base: assetBase(import.meta.env, window.location.origin),
      theme: controller.getState().theme,
      language: 'en',
    });
    let map: MaplibreMap;
    try {
      map = new MaplibreMap({
        container: el,
        style: mx.getStyle(),
        center: [6.14, 46.2],
        zoom: 4,
        attributionControl: false,
      });
    } catch {
      queueMicrotask(() => setFailed(true));
      return;
    }
    styleRef.current = mx;
    void mx.attachMap(map);

    const unsub = controller.subscribe((next) => {
      void styleRef.current?.setTheme(next.theme);
    });

    return () => {
      unsub();
      styleRef.current = null;
      map.remove();
    };
  }, [controller]);

  if (failed) {
    return (
      <div className="flex h-72 items-center justify-center rounded-md border border-border bg-muted p-4 text-small text-muted-foreground">
        WebGL is unavailable in this environment — open /gallery in a browser to preview the live
        MapX basemap.
      </div>
    );
  }

  return (
    <div
      ref={container}
      aria-label="Live MapX basemap preview"
      className="h-72 w-full overflow-hidden rounded-md border border-border bg-muted"
    />
  );
}
