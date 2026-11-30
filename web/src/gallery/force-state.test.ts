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

  it.each(['hover', 'active', 'focus-visible'])(
    'index.css forces %s inside the gallery only',
    (state) => {
      const css = readFileSync(path.resolve(import.meta.dirname, '../index.css'), 'utf8');
      const start = css.indexOf(`@custom-variant ${state} `);
      expect(start).toBeGreaterThanOrEqual(0);
      const end = css.indexOf('@custom-variant', start + 1);
      // Whitespace-insensitive: prettier may wrap long selectors.
      const rule = css
        .slice(start, end < 0 ? undefined : end)
        .replace(/\s+/g, ' ')
        .replace(/\( /g, '(')
        .replace(/ \)/g, ')');
      const forced = `[data-force-state~='${state}']`;
      expect(rule).toContain(`&:where([data-gallery] ${forced}, [data-gallery] ${forced} *)`);
      // Every synthetic branch is scoped to the gallery.
      expect(rule.split('[data-force-state').length).toBe(
        rule.split('[data-gallery] [data-force-state').length,
      );
      expect(rule).toContain(`&:${state}`);
    },
  );
});
