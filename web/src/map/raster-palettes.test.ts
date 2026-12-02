// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import { rampStops } from './raster-palettes';

describe('rampStops', () => {
  const s = { min: 0, max: 100, log: false, reverse: false };

  it('spreads the palette over the domain', () => {
    expect(rampStops(['#000', '#888', '#fff'], s)).toEqual([
      { value: 0, color: '#000' },
      { value: 50, color: '#888' },
      { value: 100, color: '#fff' },
    ]);
  });

  it('reverses as drawn, by decades on a log scale', () => {
    const stops = rampStops(['#000', '#888', '#fff'], {
      min: 1,
      max: 100,
      log: true,
      reverse: true,
    });
    expect(stops.map((x) => x.color)).toEqual(['#fff', '#888', '#000']);
    expect(stops.map((x) => x.value)).toEqual([1, 10, 100]);
  });

  it('keeps at most 16 stops of a long palette', () => {
    const many = Array.from({ length: 256 }, (_, i) => `#${i}`);
    expect(rampStops(many, s)).toHaveLength(16);
    expect(rampStops([], s)).toEqual([]);
  });
});
