// SPDX-License-Identifier: GPL-3.0-or-later
// Basemap style: Protomaps basemap schema (vector layers earth, landcover,
// landuse, water, boundaries, roads, buildings, places), written here from
// the `map` colour tokens (decision "Protomaps PMTiles basemap, self-hosted,
// token-driven style", docs/map.md). Every colour comes from one table, so
// the theme switch recolours the same layers with setPaintProperty.
import type {
  ExpressionSpecification,
  FilterSpecification,
  LayerSpecification,
  StyleSpecification,
} from '@maplibre/maplibre-gl-style-spec';

import type { MapColors } from '@/theme/tokens';

import type { BasemapConfig } from './config';

/** Source id of the basemap archive. */
export const BASEMAP_SOURCE = 'basemap';
/** Glyph template of the style, served by the `mapx-glyphs` protocol (protocols.ts). */
export const GLYPHS_URL = 'mapx-glyphs://{fontstack}/{range}';
export const FONT = 'Noto Sans Regular';
export const BASEMAP_ATTRIBUTION =
  '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://protomaps.com">Protomaps</a>';

type ColorKey = keyof MapColors;
/** Colour paint properties the basemap uses. */
export type ColorProperty = 'background-color' | 'fill-color' | 'line-color' | 'text-color' | 'text-halo-color';

/**
 * Colour paint of every layer, by token. The style and the theme switch both
 * read this table; style.test.ts checks that it covers the style exactly.
 */
const COLOR_PAINT: readonly (readonly [layer: string, property: ColorProperty, token: ColorKey])[] = [
  ['background', 'background-color', 'land'],
  ['landcover', 'fill-color', 'vegetation'],
  ['landuse-vegetation', 'fill-color', 'vegetation'],
  ['water', 'fill-color', 'water'],
  ['water-line', 'line-color', 'water'],
  ['buildings', 'fill-color', 'building'],
  ['boundaries-region', 'line-color', 'boundary'],
  ['boundaries-country', 'line-color', 'boundary'],
  ['roads-minor-casing', 'line-color', 'roadCasing'],
  ['roads-major-casing', 'line-color', 'roadCasing'],
  ['roads-highway-casing', 'line-color', 'roadCasing'],
  ['roads-minor', 'line-color', 'road'],
  ['roads-major', 'line-color', 'road'],
  ['roads-highway', 'line-color', 'road'],
  ['water-label', 'text-color', 'waterLabel'],
  ['water-label', 'text-halo-color', 'labelHalo'],
  ['places-locality', 'text-color', 'label'],
  ['places-locality', 'text-halo-color', 'labelHalo'],
  ['places-country', 'text-color', 'label'],
  ['places-country', 'text-halo-color', 'labelHalo'],
];

export interface PaintColor {
  layer: string;
  property: ColorProperty;
  value: string;
}

/** Colour paint values for `colors`: what the theme switch applies. */
export function mapPaint(colors: MapColors): PaintColor[] {
  return COLOR_PAINT.map(([layer, property, token]) => ({ layer, property, value: colors[token] }));
}

const colorsOf = (colors: MapColors, layer: string): Record<string, string> =>
  Object.fromEntries(mapPaint(colors).filter((p) => p.layer === layer).map((p) => [p.property, p.value]));

const kindIn = (...kinds: string[]): FilterSpecification => ['in', ['get', 'kind'], ['literal', kinds]];
const isPolygon: FilterSpecification = ['==', ['geometry-type'], 'Polygon'];
const isLine: FilterSpecification = ['==', ['geometry-type'], 'LineString'];
const isPoint: FilterSpecification = ['==', ['geometry-type'], 'Point'];

/** Exponential width by zoom: [zoom, width] stops. */
const width = (...stops: [number, number][]): ExpressionSpecification => [
  'interpolate',
  ['exponential', 1.6],
  ['zoom'],
  ...stops.flat(),
];

const VEGETATION = ['forest', 'wood', 'park', 'nature_reserve', 'grass', 'grassland', 'scrub', 'meadow', 'national_park'];

interface RoadClass {
  id: string;
  kinds: string[];
  minzoom: number;
  fill: ExpressionSpecification;
  casing: ExpressionSpecification;
}

const ROADS: RoadClass[] = [
  { id: 'minor', kinds: ['minor_road'], minzoom: 11, fill: width([11, 0.5], [18, 10]), casing: width([11, 1], [18, 13]) },
  { id: 'major', kinds: ['major_road'], minzoom: 7, fill: width([7, 0.5], [18, 14]), casing: width([7, 1], [18, 17]) },
  { id: 'highway', kinds: ['highway'], minzoom: 5, fill: width([5, 0.6], [18, 18]), casing: width([5, 1.2], [18, 22]) },
];

const label = (
  paint: Record<string, string>,
  id: string,
  layer: string,
  filter: FilterSpecification,
  size: ExpressionSpecification | number,
  minzoom = 0,
): LayerSpecification => ({
  id,
  type: 'symbol',
  source: BASEMAP_SOURCE,
  'source-layer': layer,
  minzoom,
  filter,
  layout: {
    'text-field': ['get', 'name'],
    'text-font': [FONT],
    'text-size': size,
    'text-max-width': 8,
  },
  paint: { ...paint, 'text-halo-width': 1.5 },
});

function layers(colors: MapColors): LayerSpecification[] {
  const c = (layer: string) => colorsOf(colors, layer);
  const src = { source: BASEMAP_SOURCE } as const;
  return [
    { id: 'background', type: 'background', paint: c('background') },
    {
      id: 'landcover',
      type: 'fill',
      ...src,
      'source-layer': 'landcover',
      filter: kindIn('forest', 'grassland', 'scrub'),
      paint: { ...c('landcover'), 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 0, 0.5, 8, 0.8] },
    },
    {
      id: 'landuse-vegetation',
      type: 'fill',
      ...src,
      'source-layer': 'landuse',
      filter: kindIn(...VEGETATION),
      paint: { ...c('landuse-vegetation'), 'fill-opacity': 0.8 },
    },
    { id: 'water', type: 'fill', ...src, 'source-layer': 'water', filter: isPolygon, paint: c('water') },
    {
      id: 'water-line',
      type: 'line',
      ...src,
      'source-layer': 'water',
      minzoom: 8,
      filter: isLine,
      paint: { ...c('water-line'), 'line-width': width([8, 0.5], [18, 6]) },
    },
    {
      id: 'buildings',
      type: 'fill',
      ...src,
      'source-layer': 'buildings',
      minzoom: 14,
      paint: { ...c('buildings'), 'fill-opacity': 0.9 },
    },
    {
      id: 'boundaries-region',
      type: 'line',
      ...src,
      'source-layer': 'boundaries',
      minzoom: 3,
      filter: ['!=', ['get', 'kind'], 'country'],
      paint: { ...c('boundaries-region'), 'line-width': width([3, 0.4], [12, 1.5]), 'line-dasharray': [3, 2], 'line-opacity': 0.6 },
    },
    {
      id: 'boundaries-country',
      type: 'line',
      ...src,
      'source-layer': 'boundaries',
      filter: ['==', ['get', 'kind'], 'country'],
      paint: { ...c('boundaries-country'), 'line-width': width([0, 0.6], [12, 2.5]) },
    },
    ...ROADS.map(
      (r): LayerSpecification => ({
        id: `roads-${r.id}-casing`,
        type: 'line',
        ...src,
        'source-layer': 'roads',
        minzoom: r.minzoom,
        filter: kindIn(...r.kinds),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { ...c(`roads-${r.id}-casing`), 'line-width': r.casing },
      }),
    ),
    ...ROADS.map(
      (r): LayerSpecification => ({
        id: `roads-${r.id}`,
        type: 'line',
        ...src,
        'source-layer': 'roads',
        minzoom: r.minzoom,
        filter: kindIn(...r.kinds),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { ...c(`roads-${r.id}`), 'line-width': r.fill },
      }),
    ),
    label(c('water-label'), 'water-label', 'water', isPoint, ['interpolate', ['linear'], ['zoom'], 0, 11, 8, 14]),
    label(c('places-locality'), 'places-locality', 'places', ['==', ['get', 'kind'], 'locality'], ['interpolate', ['linear'], ['zoom'], 4, 11, 12, 16], 4),
    label(c('places-country'), 'places-country', 'places', ['==', ['get', 'kind'], 'country'], ['interpolate', ['linear'], ['zoom'], 1, 11, 6, 16]),
  ];
}

/** The basemap style for `colors`, reading the archive and glyphs of `config`. */
export function basemapStyle(colors: MapColors, config: BasemapConfig): StyleSpecification {
  return {
    version: 8,
    name: 'MapX basemap',
    glyphs: GLYPHS_URL,
    sources: {
      [BASEMAP_SOURCE]: { type: 'vector', url: `pmtiles://${config.pmtiles}`, attribution: BASEMAP_ATTRIBUTION },
    },
    layers: layers(colors),
  };
}
