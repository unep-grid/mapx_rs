// SPDX-License-Identifier: GPL-3.0-or-later
import { nearestIndex, steppedIndex, tickPath } from './timeline';

describe('timeline', () => {
  it('draws a tick per step, thinned when the steps are dense', () => {
    expect(tickPath([0, 10, 30, 100])).toBe('M0 0V8M100 0V8M300 0V8M1000 0V8');
    const dense = Array.from({ length: 4000 }, (_, i) => i);
    const ticks = tickPath(dense).match(/M/g)?.length ?? 0;
    expect(ticks).toBeGreaterThan(100);
    expect(ticks).toBeLessThanOrEqual(161);
  });

  it('moves by keys and finds the nearest step', () => {
    expect(steppedIndex('ArrowRight', 0, 3)).toBe(1);
    expect(steppedIndex('End', 0, 3)).toBe(2);
    expect(nearestIndex([0, 10, 20], 14)).toBe(1);
  });
});
