// SPDX-License-Identifier: GPL-3.0-or-later
// The one MapLibre map of the shell, for features that add sources and
// layers (views, tools). Type-only import: MapLibre itself stays in the lazy
// map chunk (MapView.tsx).
import type { Map as MaplibreMap } from 'maplibre-gl';
import { createContext, useContext } from 'react';

export type { MaplibreMap };

export const MapContext = createContext<MaplibreMap | null>(null);

/** The map once created; null while its chunk loads or when WebGL is missing. */
export const useMap = (): MaplibreMap | null => useContext(MapContext);
