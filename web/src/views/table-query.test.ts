// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import { decodeView } from './decode';
import { NO_FILTER } from './filters';
import { tableQuery } from './table-query';
import type { ViewItem } from './types';

const view = (attribute: Record<string, unknown>, style: Record<string, unknown>): ViewItem => {
  const v = decodeView({
    id: 'V',
    type: 'vt',
    data: { source: { layerInfo: { name: 'mx_src' } }, attribute, style },
  });
  if (!v) throw new Error('view');
  return v;
};
const page = { offset: 100, limit: 50, sort: 'pop', desc: true };

describe('tableQuery', () => {
  it('sends the page, the sort and nothing else without filters', () => {
    expect(tableQuery(view({ name: 'kind' }, {}), NO_FILTER, page).toString()).toBe(
      'offset=100&limit=50&sort=pop&desc=1',
    );
  });

  it('sends legend categories as values, the null class, the search, and the ranges', () => {
    const v = view(
      { name: 'kind' },
      { rules: [{ value: 'lake' }, { value: 1 }], nulls: [{ value: '', label_en: 'None' }] },
    );
    const q = tableQuery(
      v,
      { ...NO_FILTER, legend: [1, 2], values: ['a b'], numeric: [1, 2], time: [10, 20] },
      { ...page, sort: null, desc: false },
    );
    expect([...q]).toEqual([
      ['offset', '100'],
      ['limit', '50'],
      ['lx', '1'],
      ['lv', '1'],
      ['ln', '1'],
      ['v', 'a b'],
      ['min', '1'],
      ['max', '2'],
      ['tfrom', '10'],
      ['tto', '20'],
    ]);
  });

  it('sends a numeric null value as its own range, and a class of all as any value', () => {
    const v = view(
      { name: 'pop', type: 'number' },
      { rules: [{ value: 0 }], nulls: [{ value: -999, label_en: 'No data' }] },
    );
    expect(tableQuery(v, { ...NO_FILTER, legend: [1] }, page).getAll('lr')).toEqual([
      '-999,-999,1,1',
    ]);
    const all = view({ name: 'kind' }, { rules: [{ value: 'all' }] });
    expect(tableQuery(all, { ...NO_FILTER, legend: [0] }, page).get('la')).toBe('1');
  });

  it('sends numeric legend classes as ranges, the last one open', () => {
    const v = view({ name: 'pop', type: 'number' }, { rules: [{ value: 0 }, { value: 10 }] });
    // Classes [0, 10) and [10, open), as the map draws them.
    expect(tableQuery(v, { ...NO_FILTER, legend: [0, 1] }, page).getAll('lr')).toEqual([
      '0,10,1,0',
      '10,,1,1',
    ]);
  });
});
