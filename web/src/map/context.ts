// SPDX-License-Identifier: GPL-3.0-or-later
// The one MapLibre map of the shell and the MapX style driving its basemap,
// for features that add layers (views, tools) or switch basemap options
// (map controls). Type-only imports: MapLibre stays in the lazy map chunk
// (MapView.tsx).
import type { Map as MaplibreMap } from 'maplibre-gl';
import { createContext, useContext } from 'react';

import type { MapxStyle } from '@/mapx-style/MapxStyle';

export type { MaplibreMap, MapxStyle };

export const MapContext = createContext<MaplibreMap | null>(null);
export const MapStyleContext = createContext<MapxStyle | null>(null);

/** The map once created; null while its chunk loads or when WebGL is missing. */
export const useMap = (): MaplibreMap | null => useContext(MapContext);

/** The MapX style of the map (satellite, globe, boundaries); null like the map. */
export const useMapStyle = (): MapxStyle | null => useContext(MapStyleContext);
