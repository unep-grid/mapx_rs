// SPDX-License-Identifier: GPL-3.0-or-later
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';

import { type MapColors, themes } from '@/theme/tokens';

import { BASEMAP_ATTRIBUTION, BASEMAP_SOURCE, basemapStyle, GLYPHS_URL, mapPaint } from './style';

const config = {
  pmtiles: 'http://127.0.0.1:4180/basemap/world.pmtiles',
  glyphs: 'http://127.0.0.1:4180/basemap/fonts/{fontstack}/{range}.pbf',
};

/** Every colour-valued paint property of the style, as `layer:property`. */
function colourPaint(style: ReturnType<typeof basemapStyle>): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const layer of style.layers) {
    for (const [prop, value] of Object.entries(layer.paint ?? {})) {
      if (prop.endsWith('-color')) out.set(`${layer.id}:${prop}`, value);
    }
  }
  return out;
}

describe('basemapStyle', () => {
  it.each(['light', 'dark'] as const)('is a valid MapLibre style (%s)', (name) => {
    expect(validateStyleMin(basemapStyle(themes[name].map, config))).toEqual([]);
  });

  it('reads the PMTiles archive through the pmtiles protocol, with OSM attribution', () => {
    const style = basemapStyle(themes.light.map, config);
    expect(style.sources[BASEMAP_SOURCE]).toEqual({
      type: 'vector',
      url: 'pmtiles://http://127.0.0.1:4180/basemap/world.pmtiles',
      attribution: BASEMAP_ATTRIBUTION,
    });
    expect(BASEMAP_ATTRIBUTION).toContain('OpenStreetMap');
    expect(style.glyphs).toBe(GLYPHS_URL);
  });

  it('draws background, water, vegetation, boundaries, roads, buildings and labels', () => {
    const ids = basemapStyle(themes.light.map, config).layers.map((l) => l.id);
    expect(ids[0]).toBe('background');
    for (const id of ['water', 'landcover', 'landuse-vegetation', 'boundaries-country', 'roads-highway', 'roads-highway-casing', 'buildings', 'places-country', 'places-locality', 'water-label']) {
      expect(ids, id).toContain(id);
    }
    // Casing under fill, labels on top.
    expect(ids.indexOf('roads-major-casing')).toBeLessThan(ids.indexOf('roads-major'));
    expect(ids.slice(-3).every((id) => id.includes('label') || id.startsWith('places'))).toBe(true);
  });

  it('uses only self-hosted fonts', () => {
    for (const layer of basemapStyle(themes.light.map, config).layers) {
      if (layer.type === 'symbol') expect(layer.layout?.['text-font'], layer.id).toEqual(['Noto Sans Regular']);
    }
  });
});

describe('mapPaint', () => {
  it.each(['light', 'dark'] as const)('maps every colour of the style to a map token (%s)', (name) => {
    const colors: MapColors = themes[name].map;
    const style = basemapStyle(colors, config);
    const fromStyle = colourPaint(style);
    const fromPaint = new Map(mapPaint(colors).map((p) => [`${p.layer}:${p.property}`, p.value]));
    // The recolouring covers exactly the colours of the style, with equal values.
    expect(fromPaint).toEqual(fromStyle);
    const tokenValues = new Set<string>(Object.values(colors));
    for (const value of fromPaint.values()) expect(tokenValues).toContain(value);
  });

  it('gives background the land colour and water the water colour', () => {
    const paint = mapPaint(themes.dark.map);
    expect(paint).toContainEqual({ layer: 'background', property: 'background-color', value: themes.dark.map.land });
    expect(paint).toContainEqual({ layer: 'water', property: 'fill-color', value: themes.dark.map.water });
    expect(paint).toContainEqual({ layer: 'water-label', property: 'text-color', value: themes.dark.map.waterLabel });
  });

  it('changes between themes', () => {
    const light = mapPaint(themes.light.map);
    const dark = mapPaint(themes.dark.map);
    expect(light.map((p) => p.layer)).toEqual(dark.map((p) => p.layer));
    expect(light).not.toEqual(dark);
  });
});
