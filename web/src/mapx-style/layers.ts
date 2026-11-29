// SPDX-License-Identifier: MIT
// Ported from mapx-style (https://github.com/unep-grid/mapx-style), Copyright (c) 2026 UNEP/GRID-Geneva; see ./NOTICE.md.
/**
 * Theme colours → updates of the style's layers (paint and layout), applied
 * with setPaintProperty / setLayoutProperty: no new style, no reload.
 * Layer ids are those of `style.json` (Protomaps basemap schema + MapX
 * borders and bathymetry). Notes: `background` is the ocean canvas, `earth`
 * the land fill.
 */
import type { Map as MaplibreMap } from 'maplibre-gl';

import type { ThemeColors, Visibility } from './themes';

export type StyleValue = Parameters<MaplibreMap['setPaintProperty']>[2];
export type PaintName = Parameters<MaplibreMap['setPaintProperty']>[1];
export type LayoutName = Parameters<MaplibreMap['setLayoutProperty']>[1];
export type LayoutValue = Parameters<MaplibreMap['setLayoutProperty']>[2];

export interface LayerUpdate {
  ids: readonly string[];
  paint?: Readonly<Partial<Record<PaintName, StyleValue>>>;
  layout?: Readonly<Partial<Record<LayoutName, LayoutValue>>>;
}

const fontStack = (font: string | undefined): string[] => [font || 'Noto Sans Regular'];
const allVisible = (v: readonly Visibility[]): Visibility =>
  v.every((x) => x === 'visible') ? 'visible' : 'none';

const UN_BOUNDARY_LEVELS = [1, 2, 3, 4, 8, 9, 6] as const;
const COUNTRY_0_RANKS = [0, 1, 2, 3, 4, 5, 99] as const;

export const PLACE_LABEL_LAYERS = [
  'places_locality_capital',
  'places_locality_regional',
  'places_locality_minor',
] as const;
export const WATER_LABEL_LAYERS = [
  'water-label-line',
  'water-label-point',
  'waterway-label',
] as const;

export function resolveLayers(c: ThemeColors): LayerUpdate[] {
  const text = (
    ids: readonly string[],
    e: ThemeColors[keyof ThemeColors],
    icon = true,
  ): LayerUpdate => ({
    ids,
    layout: { visibility: e.visibility, 'text-font': fontStack(e.font) },
    paint: icon ? { 'text-color': e.color, 'icon-color': e.color } : { 'text-color': e.color },
  });

  return [
    { ids: ['background'], paint: { 'background-color': c.mx_map_water.color } },
    {
      ids: ['earth'],
      layout: { visibility: c.mx_map_background.visibility },
      paint: { 'fill-color': c.mx_map_background.color },
    },
    {
      ids: ['landuse_vegetation', 'national_park', 'landcover_vegetation'],
      layout: { visibility: c.mx_map_vegetation.visibility },
      paint: { 'fill-color': c.mx_map_vegetation.color },
    },
    {
      ids: ['landuse_commercial'],
      layout: { visibility: c.mx_map_zone_commercial.visibility },
      paint: { 'fill-color': c.mx_map_zone_commercial.color },
    },
    {
      ids: ['landuse_snow'],
      layout: { visibility: c.mx_map_snow.visibility },
      paint: { 'fill-color': c.mx_map_snow.color },
    },
    {
      ids: ['water', 'water_river'],
      layout: { visibility: c.mx_map_water.visibility },
      paint: { 'fill-color': c.mx_map_water.color },
    },
    {
      ids: ['waterway'],
      layout: { visibility: c.mx_map_water.visibility },
      paint: { 'line-color': c.mx_map_water.color },
    },
    {
      ids: ['bathymetry'],
      layout: {
        visibility: allVisible([
          c.mx_map_bathymetry_low.visibility,
          c.mx_map_bathymetry_high.visibility,
        ]),
      },
      paint: {
        'fill-color': [
          'interpolate',
          ['linear'],
          ['get', 'depth_m'],
          0,
          c.mx_map_bathymetry_high.color,
          9000,
          c.mx_map_bathymetry_low.color,
        ],
      },
    },
    {
      ids: ['bathymetry-lines'],
      layout: { visibility: c.mx_map_bathymetry_lines.visibility },
      paint: { 'line-color': c.mx_map_bathymetry_lines.color },
    },
    text(['bathymetry-labels'], c.mx_map_text_bathymetry, false),
    // Hillshade visibility follows the relief state, not the theme.
    {
      ids: ['hillshade'],
      paint: {
        'hillshade-shadow-color': c.mx_map_hillshade_shadow.color,
        'hillshade-highlight-color': c.mx_map_hillshade_highlight.color,
        'hillshade-accent-color': c.mx_map_hillshade_shadow.color,
      },
    },
    {
      ids: ['contour-lines'],
      layout: { visibility: c.mx_map_contour_lines.visibility },
      paint: { 'line-color': c.mx_map_contour_lines.color },
    },
    text(['contour-labels'], c.mx_map_text_contour, false),
    {
      ids: ['country-code'],
      layout: { visibility: c.mx_map_mask.visibility },
      paint: { 'fill-color': c.mx_map_mask.color },
    },
    {
      ids: [
        'road_path_tunnel',
        'road_path',
        'road_path_bridge',
        'road_regular_tunnel',
        'road_regular',
        'road_regular_bridge',
        'road_motor_tunnel',
        'road_motor',
        'road_motor_bridge',
      ],
      layout: { visibility: c.mx_map_road.visibility },
      paint: { 'line-color': c.mx_map_road.color },
    },
    {
      ids: ['road_rail', 'road_rail_ticks'],
      layout: { visibility: c.mx_map_rail.visibility },
      paint: { 'line-color': c.mx_map_rail.color },
    },
    {
      ids: ['road_pedestrian_polygon', 'road_polygon'],
      layout: { visibility: c.mx_map_road.visibility },
      paint: { 'fill-color': c.mx_map_road.color },
    },
    {
      ids: [
        'road_path_tunnel_case',
        'road_path_case',
        'road_path_bridge_case',
        'road_regular_tunnel_case',
        'road_regular_case',
        'road_regular_bridge_case',
        'road_motor_tunnel_case',
        'road_motor_case',
        'road_motor_bridge_case',
      ],
      layout: { visibility: c.mx_map_road_border.visibility },
      paint: { 'line-color': c.mx_map_road_border.color },
    },
    { ids: ['building_extrusion'], paint: { 'fill-extrusion-color': c.mx_map_building.color } },
    {
      ids: ['building'],
      layout: { visibility: c.mx_map_building.visibility },
      paint: { 'fill-color': c.mx_map_building.color },
    },
    {
      ids: ['building_border'],
      layout: { visibility: c.mx_map_building_border.visibility },
      paint: { 'line-color': c.mx_map_building_border.color },
    },
    ...UN_BOUNDARY_LEVELS.map((i): LayerUpdate => {
      const e = c[`mx_map_boundary_un_${i}`];
      return {
        ids: [`boundary_un_${i}`],
        layout: { visibility: e.visibility },
        paint: { 'line-color': e.color },
      };
    }),
    {
      ids: ['wmo_borders_line'],
      layout: { visibility: c.mx_map_boundary_un_1.visibility },
      paint: { 'line-color': c.mx_map_boundary_un_1.color },
    },
    { ids: ['wmo_borders_poly'], layout: { visibility: c.mx_map_boundary_un_1.visibility } },
    {
      ids: ['boundary_osm'],
      layout: { visibility: c.mx_map_boundary_un_1.visibility },
      paint: { 'line-color': c.mx_map_boundary_un_1.color },
    },
    text(PLACE_LABEL_LAYERS, c.mx_map_text_place),
    text(['country_un_1_label_1'], c.mx_map_text_country_1_1),
    ...COUNTRY_0_RANKS.map((i) =>
      text([`country_un_0_label_${i}`], c[`mx_map_text_country_0_${i}`]),
    ),
    text(WATER_LABEL_LAYERS, c.mx_map_text_water),
    text(['road-label'], c.mx_map_text_road, false),
    // Halos last, as upstream.
    { ids: WATER_LABEL_LAYERS, paint: { 'text-halo-color': c.mx_map_text_water_outline.color } },
    {
      ids: ['bathymetry-labels'],
      paint: { 'text-halo-color': c.mx_map_text_bathymetry_outline.color },
    },
    {
      ids: [
        'road-label',
        ...PLACE_LABEL_LAYERS,
        ...COUNTRY_0_RANKS.map((i) => `country_un_0_label_${i}`),
        'country_un_1_label_1',
        'contour-labels',
      ],
      paint: { 'text-halo-color': c.mx_map_text_land_outline.color },
    },
  ];
}
