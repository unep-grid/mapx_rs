// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import { autoDomain, cogDraftOf, cogStyleOf, imageDomain, validateCogDraft } from './cog-draft';
import { DEFAULT_COG_STYLE } from './cog-style';

const stats = { min: 0, max: 100, mean: 40, std: 10 };

describe('cog style drafts', () => {
  it('suggests the mean ± 2σ within the range, or the full range', () => {
    expect(autoDomain(stats, 'stretch')).toEqual([20, 60]);
    expect(autoDomain({ ...stats, std: 50 }, 'stretch')).toEqual([0, 100]);
    expect(autoDomain(stats, 'full')).toEqual([0, 100]);
    // A flat band: no domain to suggest.
    expect(autoDomain({ min: 3, max: 3, mean: 3, std: 0 }, 'full')).toBeNull();
    expect(autoDomain(null, 'full')).toBeNull();
  });

  it('stretches an image over its three bands together', () => {
    const red = { min: 0, max: 900, mean: 300, std: 100 };
    const green = { min: 10, max: 2000, mean: 500, std: 100 };
    expect(imageDomain([red, green, null], 'stretch')).toEqual([100, 700]);
    expect(imageDomain([red, green, null], 'full')).toEqual([0, 2000]);
    expect(imageDomain([null, null, null], 'full')).toBeNull();
  });

  it('edits numbers as texts and gives the style back', () => {
    const style = { ...DEFAULT_COG_STYLE, min: 2, max: 8.5, nodata: -9999 };
    const draft = cogDraftOf(style);
    expect(draft).toMatchObject({ min: '2', max: '8.5', nodata: '-9999', rgbMax: '255', z: '1' });
    expect(cogDraftOf({ ...style, min: 7.399000000000001 }).min).toBe('7.399');
    expect(
      cogStyleOf({ ...draft, min: ' 1e1 ', max: '20', nodata: '', rgbMax: '1000', z: '2.5' }),
    ).toEqual({
      ...style,
      min: 10,
      max: 20,
      nodata: null,
      rgb: { ...style.rgb, max: 1000 },
      hillshade: { ...style.hillshade, z: 2.5 },
    });
  });

  it('sends only valid parts: a domain left wrong in another mode keeps the last valid one', () => {
    const ok = cogDraftOf({ ...DEFAULT_COG_STYLE, min: 1, max: 2 });
    const relief = { ...ok, style: { ...ok.style, mode: 'hillshade' as const } };
    expect(cogStyleOf({ ...relief, min: '200', max: '100' })).toMatchObject({ min: 1, max: 2 });
    expect(cogStyleOf({ ...relief, rgbMin: '300' }).rgb).toMatchObject({ min: 0, max: 255 });
    expect(cogStyleOf({ ...relief, z: '2000000' }).hillshade.z).toBe(1);
    // A log scale needs a minimum above zero, or it is not sent.
    const log = { ...relief, style: { ...relief.style, log: true }, min: '0', max: '10' };
    expect(cogStyleOf(log)).toMatchObject({ log: false, min: 0, max: 10 });
  });

  it('checks the fields the mode draws: numbers, order, log above zero', () => {
    const ok = cogDraftOf({ ...DEFAULT_COG_STYLE, min: 1, max: 2 });
    expect(validateCogDraft(ok)).toEqual({});
    expect(validateCogDraft({ ...ok, min: 'x' })).toEqual({ min: 'number' });
    expect(validateCogDraft({ ...ok, min: '3' })).toEqual({ max: 'order' });
    expect(validateCogDraft({ ...ok, nodata: 'n' })).toEqual({ nodata: 'number' });
    const log = { ...ok, style: { ...ok.style, log: true }, min: '0' };
    expect(validateCogDraft(log)).toEqual({ min: 'log' });
    // An image: its stretch, not the ramp.
    const image = { ...ok, style: { ...ok.style, mode: 'rgb' as const }, min: 'x' };
    expect(validateCogDraft(image)).toEqual({});
    expect(validateCogDraft({ ...image, rgbMin: '300' })).toEqual({ rgbMax: 'order' });
    // Relief: its exaggeration; the ramp only when blended.
    const relief = { ...ok, style: { ...ok.style, mode: 'hillshade' as const }, min: 'x' };
    expect(validateCogDraft(relief)).toEqual({});
    expect(validateCogDraft({ ...relief, z: '0' })).toEqual({ z: 'positive' });
    expect(validateCogDraft({ ...relief, z: '2000000' })).toEqual({ z: 'range' });
    expect(validateCogDraft({ ...relief, z: '0.00001' })).toEqual({ z: 'range' });
    const blend = {
      ...relief,
      style: { ...relief.style, hillshade: { ...relief.style.hillshade, blend: true } },
    };
    expect(validateCogDraft(blend)).toEqual({ min: 'number' });
  });
});
