// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { uiVariables } from '@/mapx-style/css';
import { getTheme, THEME_IDS } from '@/mapx-style/themes';

import { renderThemesCss } from './theme-css';

const cssPath = path.join(import.meta.dirname, 'themes.css');

describe('themes.css', () => {
  it('is generated from the MapX style themes (run `npm run tokens -w web` to refresh)', () => {
    const expected = renderThemesCss();
    if (process.env.MAPX_WRITE_TOKENS === '1') writeFileSync(cssPath, expected);
    expect(readFileSync(cssPath, 'utf8')).toBe(expected);
  });

  it('has one block per theme with every interface variable', () => {
    const css = renderThemesCss();
    for (const id of THEME_IDS) {
      const start = css.indexOf(`[data-mx-theme='${id}'] {`);
      expect(start).toBeGreaterThan(0);
      const body = css.slice(start, css.indexOf('}', start));
      for (const [k, v] of Object.entries(uiVariables(getTheme(id).colors)))
        expect(body).toContain(`${k}: ${v};`);
      expect(body).toContain(`color-scheme: ${getTheme(id).dark ? 'dark' : 'light'};`);
    }
  });

  it('follows the system before any script runs', () => {
    const css = renderThemesCss();
    expect(css).toMatch(
      /^:root:not\(\[data-mx-theme\]\) \{\n {2}--mx_ui_text: rgb\(53, 53, 53\);/m,
    );
    expect(css).toMatch(
      /@media \(prefers-color-scheme: dark\) \{\n {2}:root:not\(\[data-mx-theme\]\) \{/,
    );
  });
});
