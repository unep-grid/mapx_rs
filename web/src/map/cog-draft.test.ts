// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import { DEFAULT_COG_STYLE } from './cog-style';
import { autoDomain, cogDraftOf, cogStyleOf, validateCogDraft } from './cog-draft';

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

  it('edits numbers as texts and gives the style back', () => {
    const style = { ...DEFAULT_COG_STYLE, min: 2, max: 8.5, nodata: -9999 };
    const draft = cogDraftOf(style);
    expect(draft).toMatchObject({ min: '2', max: '8.5', nodata: '-9999' });
    expect(cogDraftOf({ ...style, min: 7.399000000000001 }).min).toBe('7.399');
    expect(cogStyleOf({ ...draft, min: ' 1e1 ', max: '20', nodata: '' })).toEqual({
      ...style,
      min: 10,
      max: 20,
      nodata: null,
    });
  });

  it('says what is wrong: numbers, order, log above zero', () => {
    const ok = cogDraftOf({ ...DEFAULT_COG_STYLE, min: 1, max: 2 });
    expect(validateCogDraft(ok)).toEqual({});
    expect(validateCogDraft({ ...ok, min: 'x' })).toEqual({ min: 'number' });
    expect(validateCogDraft({ ...ok, min: '3' })).toEqual({ max: 'order' });
    expect(validateCogDraft({ ...ok, nodata: 'n' })).toEqual({ nodata: 'number' });
    const log = { ...ok, style: { ...ok.style, log: true }, min: '0' };
    expect(validateCogDraft(log)).toEqual({ min: 'log' });
    // An image as it is: only its opacity counts.
    expect(validateCogDraft({ ...ok, min: 'x', style: { ...ok.style, mode: 'rgb' } })).toEqual({});
  });
});
