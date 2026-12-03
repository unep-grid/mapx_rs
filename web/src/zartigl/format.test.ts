// SPDX-License-Identifier: GPL-3.0-or-later
import { dateFormat, numberFormat } from './format';

describe('zartigl formats', () => {
  it('reads dates at the granularity of the axis, in UTC', () => {
    const at = Date.UTC(2026, 4, 11, 23, 30);
    expect(dateFormat('en', 'day')(at)).toBe('May 11, 2026');
    expect(dateFormat('en', 'month')(at)).toBe('May 2026');
    expect(dateFormat('fr', 'day')(at)).toBe('11 mai 2026');
    expect(dateFormat('en', 'minute')(at)).toMatch(/11:30 PM/);
  });

  it('reads numbers with their unit and sensible decimals', () => {
    expect(numberFormat('en', 'm')(-0.494)).toBe('-0.494 m');
    expect(numberFormat('en', 'm')(-5727.92)).toBe('-5,728 m');
    expect(numberFormat('en')(26.4567)).toBe('26.46');
  });
});
