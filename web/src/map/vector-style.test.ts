// SPDX-License-Identifier: GPL-3.0-or-later
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import type { LayerSpecification } from 'maplibre-gl';

import { borderColor, decodeVector, type LayerContext, vectorLayers } from './vector-style';

const rule = (value: unknown, color: string, extra: Record<string, unknown> = {}) => ({
  value,
  color,
  opacity: 0.7,
  size: 1,
  sprite: 'none',
  label_en: `L${String(value)}`,
  ...extra,
});

/** The legacy shape of a numeric choropleth (from the dump). */
const CHOROPLETH = {
  source: { layerInfo: { name: 'mx_src', maskName: {} } },
  attribute: { name: 'pop', type: 'number', names: ['pop'] },
  geometry: { type: 'polygon' },
  style: {
    rules: [rule(1, '#e8f6fa'), rule(130000, '#a3dcdc'), rule(1000000, '#53b993')],
    nulls: [
      {
        value: '0',
        color: '#fb0ad3',
        opacity: 0.5,
        size: 1,
        sprite: 'none',
        label_en: 'Zero as No Data',
      },
    ],
    custom: { json: '{"enable": false}' },
    polygonBorderConfig: { enable: true, color: '#000000', opacity: 0.5 },
  },
};

const ctx = (sprites: Record<string, number> = {}): LayerContext => ({
  source: 'mx-view-src:V',
  sourceLayer: 'V',
  prefix: 'mx-view:V:',
  sprite: (name) => (name in sprites ? { image: name, width: sprites[name] ?? 64 } : null),
  fallbackColor: '#3070ff',
});

/** The layers are valid MapLibre layers (style spec). */
function valid(layers: LayerSpecification[]) {
  const errors = validateStyleMin({
    version: 8,
    sources: { 'mx-view-src:V': { type: 'vector', tiles: ['http://x/{z}/{x}/{y}'] } },
    layers,
    sprite: 'http://x/sprite',
  } as never);
  expect(errors.map((e) => e.message)).toEqual([]);
}

describe('decodeVector', () => {
  it('reads the legacy style of a vector view', () => {
    const spec = decodeVector(CHOROPLETH);
    expect(spec).toMatchObject({
      source: 'mx_src',
      attribute: 'pop',
      numeric: true,
      geometry: 'polygon',
      hideNulls: false,
      custom: null,
    });
    expect(spec?.rules.map((r) => r.value)).toEqual([1, 130000, 1000000]);
    expect(spec?.nulls).toMatchObject({
      value: '0',
      color: '#fb0ad3',
      label: { en: 'Zero as No Data' },
    });
    expect(spec?.border).toMatchObject({ enable: true, color: '#000000' });
  });

  it('drops what cannot be drawn and refuses a view without source', () => {
    expect(decodeVector({ attribute: { name: 'a' } })).toBeNull();
    const spec = decodeVector({
      source: { layerInfo: { name: 's' } },
      style: { rules: [rule(null, '#fff'), rule('A', 'red'), 'x'], custom: { json: '{not json' } },
    });
    expect(spec?.rules).toHaveLength(1);
    expect(spec?.rules[0]?.color).toBe('#a9a9a9');
    expect(spec?.custom).toBeNull();
    expect(spec?.geometry).toBe('point');
  });
});

describe('vectorLayers', () => {
  it('draws a view without rules (a new upload) in the view palette colour, hsl included', () => {
    const spec = decodeVector({
      source: { layerInfo: { name: 'mx_src' } },
      attribute: { name: 'kind', type: 'string' },
      geometry: { type: 'point' },
    });
    if (!spec) throw new Error('spec');
    for (const [fallbackColor, expected] of [
      ['hsl(30, 100%, 50%)', 'rgba(255,128,0,0.7)'],
      ['hsl(216, 42%, 45%)', 'rgba(67,105,163,0.7)'],
      ['#3070ff', 'rgba(48,112,255,0.7)'],
    ] as const) {
      const { layers } = vectorLayers(spec, { ...ctx(), fallbackColor });
      valid(layers);
      expect((layers[0] as { paint: Record<string, unknown> }).paint['circle-color']).toBe(
        expected,
      );
    }
  });

  it('draws numeric classes with their bounds, the null class below, the first rule on top', () => {
    const spec = decodeVector(CHOROPLETH);
    if (!spec) throw new Error('spec');
    const { layers, legend } = vectorLayers(spec, ctx());
    valid(layers);
    expect(layers.map((l) => l.id)).toEqual([
      'mx-view:V:null:fill',
      'mx-view:V:r2:fill',
      'mx-view:V:r1:fill',
      'mx-view:V:r0:fill',
    ]);
    const value = ['to-number', ['get', 'pop'], 0];
    const withValue = ['all', ['has', 'pop'], ['!', ['==', value, 0]]];
    expect((layers[3] as { filter: unknown }).filter).toEqual([
      'all',
      withValue,
      ['all', ['>=', value, 1], ['<', value, 130000]],
    ]);
    // The last class is open above.
    expect((layers[1] as { filter: unknown }).filter).toEqual([
      'all',
      withValue,
      ['>=', value, 1000000],
    ]);
    // With a null value (0), the null class is the features holding it.
    expect((layers[0] as { filter: unknown }).filter).toEqual([
      'all',
      ['has', 'pop'],
      ['==', value, 0],
    ]);
    expect((layers[3] as { paint: Record<string, unknown> }).paint).toEqual({
      'fill-color': 'rgba(232,246,250,0.7)',
      'fill-outline-color': 'rgba(0,0,0,0.5)',
    });
    expect(legend.map((l) => [l.label.en, l.isNull])).toEqual([
      ['L1', false],
      ['L130000', false],
      ['L1000000', false],
      ['Zero as No Data', true],
    ]);
  });

  it('honours the upper bound setting and the layer order setting', () => {
    const spec = decodeVector({
      ...CHOROPLETH,
      style: {
        ...CHOROPLETH.style,
        includeUpperBoundInInterval: true,
        reverseLayer: true,
        hideNulls: true,
      },
    });
    if (!spec) throw new Error('spec');
    const { layers, legend } = vectorLayers(spec, ctx());
    expect(layers.map((l) => l.id)).toEqual([
      'mx-view:V:r0:fill',
      'mx-view:V:r1:fill',
      'mx-view:V:r2:fill',
    ]);
    const value = ['to-number', ['get', 'pop'], 0];
    expect((layers[1] as { filter: unknown }).filter).toEqual([
      'all',
      ['has', 'pop'],
      ['all', ['>', value, 130000], ['<=', value, 1000000]],
    ]);
    expect(legend.some((l) => l.isNull)).toBe(false);
  });

  it('draws categories as text, icons on points and patterns over polygons', () => {
    const points = decodeVector({
      source: { layerInfo: { name: 's' } },
      attribute: { name: 'kind', type: 'string' },
      geometry: { type: 'point' },
      style: {
        rules: [
          rule('mine', '#ff0000', { sprite: 'maki-marker-15', size: 32 }),
          rule(5, '#00ff00'),
        ],
      },
    });
    if (!points) throw new Error('spec');
    const p = vectorLayers(points, ctx({ 'maki-marker-15': 16 }));
    valid(p.layers);
    const icon = p.layers.find((l) => l.id.endsWith('r0:icon')) as {
      layout: Record<string, unknown>;
      filter: unknown;
    };
    expect(icon.layout['icon-image']).toBe('maki-marker-15');
    expect(icon.layout['icon-size']).toBe(2);
    expect(icon.filter).toEqual(['all', ['has', 'kind'], ['==', ['get', 'kind'], 'mine']]);
    expect(p.layers.find((l) => l.id.endsWith('r1:circle'))).toMatchObject({
      type: 'circle',
      paint: { 'circle-radius': 0.5 },
    });

    const areas = decodeVector({
      ...CHOROPLETH,
      attribute: { name: 'kind' },
      style: { rules: [rule('a', '#123456', { sprite: 't_b_woven_01' })] },
    });
    if (!areas) throw new Error('spec');
    const a = vectorLayers(areas, ctx({ t_b_woven_01: 32 }));
    valid(a.layers);
    expect(a.layers.map((l) => l.id)).toContain('mx-view:V:r0:pattern');
    // A sprite the map does not have: drawn without it.
    expect(vectorLayers(areas, ctx()).layers.map((l) => l.id)).not.toContain(
      'mx-view:V:r0:pattern',
    );
  });

  it('scales sizes with the zoom when the view asks, and draws lines', () => {
    const spec = decodeVector({
      source: { layerInfo: { name: 's' } },
      attribute: { name: 'k' },
      geometry: { type: 'line' },
      style: {
        rules: [rule('all', '#0000ff', { size: 3 })],
        zoomConfig: {
          zoomMin: 2,
          zoomMax: 12,
          sizeFactorZoomMin: 0.5,
          sizeFactorZoomMax: 2,
          sizeFactorZoomExponent: 1.2,
        },
      },
    });
    if (!spec) throw new Error('spec');
    const { layers } = vectorLayers(spec, ctx());
    valid(layers);
    const line = layers.find((l) => l.id.endsWith('all:line')) as {
      paint: Record<string, unknown>;
      minzoom: number;
    };
    expect(line.paint['line-width']).toEqual([
      'interpolate',
      ['exponential', 1.2],
      ['zoom'],
      2,
      1.5,
      12,
      6,
    ]);
    expect(line.minzoom).toBe(2);
  });

  it('uses a custom style as given, and one style when there is no rule', () => {
    const custom = decodeVector({
      ...CHOROPLETH,
      style: {
        custom: {
          json: JSON.stringify({
            enable: true,
            type: 'fill',
            paint: { 'fill-color': '#f00' },
            layout: {},
            filter: [],
            minzoom: 0,
            maxzoom: 22,
          }),
        },
      },
    });
    if (!custom) throw new Error('spec');
    const c = vectorLayers(custom, ctx());
    valid(c.layers);
    expect(c.layers).toHaveLength(1);
    expect(c.layers[0]).toMatchObject({
      id: 'mx-view:V:custom',
      type: 'fill',
      paint: { 'fill-color': '#f00' },
    });

    const plain = decodeVector({
      source: { layerInfo: { name: 's' } },
      geometry: { type: 'polygon' },
    });
    if (!plain) throw new Error('spec');
    const d = vectorLayers(plain, ctx());
    valid(d.layers);
    expect(d.layers).toHaveLength(1);
    expect((d.layers[0] as { paint: Record<string, unknown> }).paint['fill-color']).toBe(
      'rgba(48,112,255,0.7)',
    );
  });

  it('picks a contrasting outline when asked', () => {
    const spec = decodeVector({
      ...CHOROPLETH,
      style: {
        ...CHOROPLETH.style,
        polygonBorderConfig: { enable: true, enableAutoColor: true, opacity: 1 },
      },
    });
    if (!spec) throw new Error('spec');
    const light = spec.rules[0];
    if (!light) throw new Error('rule');
    expect(borderColor(spec, light)).toBe('rgba(139,148,150,1)');
    expect(borderColor(spec, { ...light, color: '#000000' })).toBe('rgba(102,102,102,1)');
  });
});

describe('legacy class edges', () => {
  const classes = (style: Record<string, unknown>, type = 'number', attribute = 'v') => {
    const spec = decodeVector({
      source: { layerInfo: { name: 's' } },
      attribute: { name: attribute, type },
      geometry: { type: 'point' },
      style: { hideNulls: true, ...style },
    });
    if (!spec) throw new Error('spec');
    return vectorLayers(spec, ctx()).layers.map((l) => (l as { filter: unknown[] }).filter[2]);
  };

  it('draws a boundary value in one class only, upper bounds included or not', () => {
    const value = ['to-number', ['get', 'v'], 0];
    const rules = [rule(0, '#111111'), rule(10, '#222222')];
    // Bottom to top: the open last class first.
    expect(classes({ rules, includeUpperBoundInInterval: true })).toEqual([
      ['>', value, 10],
      ['all', ['>=', value, 0], ['<=', value, 10]],
    ]);
    expect(classes({ rules })).toEqual([
      ['>=', value, 10],
      ['all', ['>=', value, 0], ['<', value, 10]],
    ]);
    // An explicit last class ending where the previous one ended adds nothing.
    const closed = [rule(0, '#111111', { value_to: 10 }), rule(10, '#222222', { value_to: 10 })];
    expect(classes({ rules: closed, includeUpperBoundInInterval: true })).toHaveLength(1);
  });

  it('keeps categories of every type apart, and reads gid from the feature id', () => {
    const rules = [
      rule(true, '#111111'),
      rule(false, '#222222'),
      rule(1, '#333333'),
      rule('1', '#444444'),
    ];
    expect(classes({ rules }, 'string', 'flag')).toEqual([
      ['==', ['get', 'flag'], '1'],
      ['==', ['get', 'flag'], 1],
      ['==', ['get', 'flag'], false],
      ['==', ['get', 'flag'], true],
    ]);
    expect(classes({ rules: [rule(5, '#111111')] }, 'string', 'gid')).toEqual([
      ['==', ['coalesce', ['id'], ['get', 'gid']], 5],
    ]);
  });

  it('draws missing values as nulls only without a null value', () => {
    const spec = decodeVector({
      source: { layerInfo: { name: 's' } },
      attribute: { name: 'v', type: 'number' },
      style: {
        rules: [rule(1, '#111111')],
        nulls: [{ value: '', color: '#999999', label_en: 'None' }],
      },
    });
    if (!spec) throw new Error('spec');
    expect((vectorLayers(spec, ctx()).layers[0] as { filter: unknown }).filter).toEqual([
      '!',
      ['has', 'v'],
    ]);
  });
});
