// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { forced } from './force-state';

describe('forced states', () => {
  it('marks an element with the state to draw', () => {
    expect(forced('hover')).toEqual({ 'data-force-state': 'hover' });
    expect(forced(undefined)).toEqual({});
  });

  it.each(['hover', 'active', 'focus-visible'])('index.css extends the %s variant to data-force-state', (state) => {
    const css = readFileSync(path.resolve(import.meta.dirname, '../index.css'), 'utf8');
    const start = css.indexOf(`@custom-variant ${state} `);
    expect(start).toBeGreaterThanOrEqual(0);
    const end = css.indexOf('@custom-variant', start + 1);
    const rule = css.slice(start, end < 0 ? undefined : end);
    expect(rule).toContain(`&:where([data-force-state~='${state}'])`);
    expect(rule).toContain(`&:${state}`);
  });
});
