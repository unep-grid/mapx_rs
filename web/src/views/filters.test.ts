// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import { decodeVector } from '../map/vector-style';

import { filterExpressions, filterTools, NO_FILTER } from './filters';

const spec = (attribute: Record<string, unknown>, style: Record<string, unknown> = {}) => {
  const s = decodeVector({ source: { layerInfo: { name: 'mx_src' } }, attribute, style });
  if (!s) throw new Error('spec');
  return s;
};

const categories = spec(
  { name: 'kind', type: 'string', names: ['kind', 'mx_t0', 'mx_t1'] },
  {
    rules: [
      { value: 'lake', color: '#0000ff' },
      { value: 'river', color: '#00ff00' },
    ],
  },
);
const numbers = spec(
  { name: 'pop', type: 'number', names: ['mx_t0'] },
  { rules: [{ value: 0, color: '#000000' }], nulls: [{ value: -999, color: '#cccccc' }] },
);

describe('filterTools', () => {
  it('offers what the attribute type allows, as legacy', () => {
    expect(filterTools(categories)).toEqual({
      legend: true,
      values: true,
      numeric: false,
      time: true,
    });
    expect(filterTools(numbers)).toEqual({
      legend: true,
      values: false,
      numeric: true,
      time: true,
    });
    expect(filterTools(null)).toEqual({
      legend: false,
      values: false,
      numeric: false,
      time: false,
    });
  });
});

describe('filterExpressions', () => {
  it('adds nothing without a filter', () => {
    expect(filterExpressions(categories, NO_FILTER)).toEqual([]);
  });

  it('keeps the chosen legend classes', () => {
    const [f] = filterExpressions(categories, { ...NO_FILTER, legend: [1] });
    expect(f).toEqual(['any', ['all', ['has', 'kind'], ['==', ['get', 'kind'], 'river']]]);
  });

  it('keeps the chosen values, compared as text', () => {
    expect(filterExpressions(categories, { ...NO_FILTER, values: ['lake', 'true'] })).toEqual([
      [
        'any',
        ['==', ['to-string', ['get', 'kind']], 'lake'],
        ['==', ['to-string', ['get', 'kind']], 'true'],
      ],
    ]);
  });

  it('keeps a numeric range, values that are not numbers, and the null class', () => {
    const [f] = filterExpressions(numbers, { ...NO_FILTER, numeric: [1, 5] });
    expect(f).toEqual([
      'any',
      [
        'all',
        ['has', 'pop'],
        [
          'any',
          ['!=', ['typeof', ['get', 'pop']], 'number'],
          ['all', ['>=', ['get', 'pop'], 1], ['<=', ['get', 'pop'], 5]],
        ],
      ],
      ['all', ['has', 'pop'], ['==', ['to-number', ['get', 'pop'], 0], -999]],
    ]);
  });

  it('keeps periods overlapping the time range, or starts within it without an end', () => {
    const t = (s: typeof categories) => filterExpressions(s, { ...NO_FILTER, time: [10, 20] })[0];
    const text = [
      ['==', ['typeof', ['get', 'mx_t0']], 'string'],
      ['==', ['typeof', ['get', 'mx_t1']], 'string'],
    ];
    expect(t(categories)).toEqual([
      'any',
      ...text,
      ['all', ['<=', ['get', 'mx_t0'], 20], ['>=', ['get', 'mx_t1'], 10]],
    ]);
    expect(t(numbers)).toEqual([
      'any',
      ...text,
      ['all', ['>=', ['get', 'mx_t0'], 10], ['<=', ['get', 'mx_t0'], 20]],
    ]);
  });
});
