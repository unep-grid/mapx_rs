// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import {
  createEmptyRule,
  decodeStyleDraft,
  draftToVectorSpec,
  encodeStyleDraft,
  filterSpritesForGeometry,
  rulesFromClasses,
  validateStyleDraft,
  type SpriteEntry,
} from './style-draft';
import { paletteColors } from './palettes';
import { decodeVector } from './vector-style';

describe('style-draft', () => {
  it('decodes and encodes a numeric vector style round-trip', () => {
    const rawData: Record<string, unknown> = {
      source: { layerInfo: { name: 'mx_lakes' } },
      attribute: { name: 'area', type: 'number', names: ['area', 'name'] },
      geometry: { type: 'polygon' },
      style: {
        rules: [
          {
            value: 0,
            value_to: 50,
            color: '#abc',
            opacity: 0.8,
            size: 2,
            sprite: 't_b_lines_01',
            label_en: 'Small',
            label_fr: 'Petit',
          },
          {
            value: 50,
            color: '#d7191c',
            opacity: 0.9,
            size: 2,
            label_en: 'Large',
          },
        ],
        nulls: [
          {
            value: -999,
            color: '#a9a9a9',
            opacity: 0.5,
            size: 1,
            label_en: 'Missing',
          },
        ],
        hideNulls: false,
        includeUpperBoundInInterval: true,
        reverseLayer: true,
        showSymbolLabel: false,
        zoomConfig: {
          zoomMin: 2,
          zoomMax: 16,
          sizeFactorZoomMin: 0.5,
          sizeFactorZoomMax: 2,
          sizeFactorZoomExponent: 1.5,
        },
        polygonBorderConfig: {
          enable: true,
          enableAutoColor: true,
          color: '#111',
          opacity: 0.6,
        },
        titleLegend: { en: 'Lake area', fr: 'Surface' },
        custom: { json: '{"enable":false,"type":"fill"}' },
      },
    };

    const draft = decodeStyleDraft(rawData, 'polygon');
    expect(draft.rules).toHaveLength(2);
    expect(draft.rules[0]?.color).toBe('#aabbcc');
    expect(draft.rules[0]?.value).toBe('0');
    expect(draft.rules[0]?.valueTo).toBe('50');
    expect(draft.rules[0]?.sprite).toBe('t_b_lines_01');
    expect(draft.rules[0]?.label).toEqual({ en: 'Small', fr: 'Petit' });
    expect(draft.nulls.value).toBe('-999');
    expect(draft.border.color).toBe('#111111');
    expect(draft.border.auto).toBe(true);
    expect(draft.titleLegend).toEqual({ en: 'Lake area', fr: 'Surface' });

    const encoded = encodeStyleDraft(draft, true);
    const baseSpec = decodeVector(rawData);
    if (!baseSpec) throw new Error('expected vector spec');
    const preview = draftToVectorSpec(baseSpec, draft);
    expect(preview.rules).toHaveLength(2);
    expect(preview.rules[0]?.value).toBe(0);
    expect(preview.rules[0]?.valueTo).toBe(50);
    expect(preview.rules[0]?.color).toBe('#aabbcc');
    expect(preview.rules[0]?.sprite).toBe('t_b_lines_01');
    expect(preview.includeUpperBound).toBe(true);
    expect(preview.reverseLayer).toBe(true);
    expect(preview.border.enable).toBe(true);
    expect(preview.zoom.min).toBe(2);
    expect((encoded.titleLegend as Record<string, string>).fr).toBe('Surface');
  });

  it('builds rules from classes: palette colours or sizes, labels kept on demand', () => {
    const ranges = [
      { kind: 'range' as const, from: 0, to: 25.5, count: 10 },
      { kind: 'range' as const, from: 25.5, to: 100, count: 3 },
    ];
    const opts = {
      mode: 'colors' as const,
      palette: 'Blues',
      reverse: false,
      opacity: 0.7,
      size: 6,
      sizeStart: 5,
      sizeEnd: 25,
      color: '#204a87',
      preserveLabels: false,
      language: 'en',
    };
    const colored = rulesFromClasses(ranges, opts);
    expect(colored.map((r) => [r.value, r.valueTo])).toEqual([
      ['0', '25.5'],
      ['25.5', '100'],
    ]);
    expect(colored[0]?.color).toBe(paletteColors('Blues', 2)[0]);
    expect(colored[1]?.label.en).toBe('25.5 – 100');
    expect(colored.every((r) => r.size === 6 && r.opacity === 0.7)).toBe(true);

    const sized = rulesFromClasses(ranges, { ...opts, mode: 'sizes' });
    expect(sized.map((r) => r.size)).toEqual([5, 25]);
    expect(sized.every((r) => r.color === '#204a87')).toBe(true);

    const kept = rulesFromClasses(
      [{ kind: 'value', value: 'Forest', count: 4 }],
      { ...opts, preserveLabels: true },
      [{ ...createEmptyRule('point'), label: { en: 'Woods', fr: 'Bois' } }],
    );
    expect(kept[0]?.value).toBe('Forest');
    expect(kept[0]?.label).toEqual({ en: 'Woods', fr: 'Bois' });
  });

  it('keeps a numeric missing value numeric on a categorical view, and renderer fallbacks', () => {
    const draft = decodeStyleDraft(
      { style: { rules: [{ value: 'a' }], nulls: [{ value: -999 }] } },
      'point',
    );
    // A stored rule without colour or opacity is drawn grey at 0.5: kept so on save.
    expect(draft.rules[0]?.color).toBe('#a9a9a9');
    expect(draft.rules[0]?.opacity).toBe(0.5);
    const encoded = encodeStyleDraft(draft, false);
    expect((encoded.nulls as { value: unknown }[])[0]?.value).toBe(-999);
  });

  it('saves a missing null rule as the renderer draws it: no legend entry, same size', () => {
    const draft = decodeStyleDraft({ style: { rules: [{ value: 'a' }] } }, 'point');
    const nulls = (encodeStyleDraft(draft, false).nulls as Record<string, unknown>[])[0] ?? {};
    expect(nulls.size).toBe(2);
    expect(Object.keys(nulls).filter((k) => k.startsWith('label_'))).toEqual([]);
  });

  it('validates rule values and custom JSON', () => {
    const draft = decodeStyleDraft({}, 'point');
    draft.rules = [
      {
        id: 'r1',
        value: 'abc',
        valueTo: '',
        color: '#2b83ba',
        opacity: 0.7,
        size: 7,
        sprite: '',
        label: {},
      },
    ];
    expect(validateStyleDraft(draft, true).rules).toBeDefined();
    expect(validateStyleDraft(draft, false).rules).toBeUndefined();

    draft.customJson = '{invalid';
    expect(validateStyleDraft(draft, false).customJson).toBeDefined();
    draft.customJson = '{"enable":true,"type":"circle"}';
    expect(validateStyleDraft(draft, false).customJson).toBeUndefined();
  });

  it('filters sprites by geometry kind', () => {
    const sprites: SpriteEntry[] = [
      { id: 'maki-park-11', group: 'maki', sprite: 'default', x: 0, y: 0, w: 11, h: 11, sdf: true },
      {
        id: 't_b_lines_01',
        group: 'pattern',
        sprite: 'patterns',
        x: 0,
        y: 0,
        w: 32,
        h: 32,
        sdf: false,
      },
      {
        id: 'geo-sand',
        group: 'geology',
        sprite: 'patterns',
        x: 0,
        y: 0,
        w: 32,
        h: 32,
        sdf: false,
      },
    ];
    expect(filterSpritesForGeometry(sprites, 'point').map((s) => s.id)).toEqual([
      'maki-park-11',
      'geo-sand',
    ]);
    expect(filterSpritesForGeometry(sprites, 'polygon').map((s) => s.id)).toEqual([
      't_b_lines_01',
      'geo-sand',
    ]);
    expect(filterSpritesForGeometry(sprites, 'line')).toHaveLength(0);
  });
});
