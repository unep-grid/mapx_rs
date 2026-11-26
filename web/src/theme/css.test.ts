// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { cssVariables, renderTokensCss } from './css';
import { baseTokens, themeNames, themes } from './tokens';

const cssPath = path.join(import.meta.dirname, 'tokens.css');

describe('tokens.css', () => {
  it('is generated from tokens.ts (run `npm run tokens -w web` to refresh)', () => {
    const expected = renderTokensCss();
    if (process.env.MAPX_WRITE_TOKENS === '1') writeFileSync(cssPath, expected);
    expect(readFileSync(cssPath, 'utf8')).toBe(expected);
  });

  it('starts with the SPDX header', () => {
    expect(renderTokensCss().split('\n')[0]).toBe('/* SPDX-License-Identifier: GPL-3.0-or-later */');
  });

  it('declares one variable per token, kebab-cased under --mx-', () => {
    const vars = cssVariables(themes.light);
    expect(vars['--mx-color-primary-foreground']).toBe(themes.light.color.primaryForeground);
    expect(vars['--mx-map-road-casing']).toBe(themes.light.map.roadCasing);
    expect(vars['--mx-chart-1']).toBe(themes.light.chart[0]);
    expect(vars['--mx-elevation-2']).toBe(themes.light.elevation[2]);
    expect(vars['--mx-radius-lg']).toBe(baseTokens.radius.lg);
    expect(vars['--mx-text-body']).toBe(baseTokens.text.body);
    expect(vars['--mx-space-inset']).toBe(baseTokens.space.inset);
    const css = renderTokensCss();
    for (const name of Object.keys(vars)) expect(css).toContain(`${name}:`);
  });

  it('gives both themes the same keys', () => {
    expect(Object.keys(cssVariables(themes.dark))).toEqual(Object.keys(cssVariables(themes.light)));
  });

  it('uses opaque #rrggbb colours only', () => {
    for (const name of themeNames) {
      const t = themes[name];
      for (const c of [...Object.values(t.color), ...Object.values(t.map), ...t.chart]) {
        expect(c).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });

  it('maps tokens into Tailwind and switches on data-theme', () => {
    const css = renderTokensCss();
    expect(css).toContain('@theme inline {');
    expect(css).toContain('--color-primary: var(--mx-color-primary);');
    expect(css).toContain('--radius-lg: var(--mx-radius-lg);');
    expect(css).toContain('--font-sans: var(--mx-font-sans);');
    expect(css).toContain(":root[data-theme='dark'],\n[data-theme='dark'] {");
    expect(css).toContain("@media (prefers-color-scheme: dark) {\n  :root:not([data-theme='light']) {");
  });

  it('scopes a theme to any element, so a light region can sit in a dark page and back', () => {
    const css = renderTokensCss();
    const scoped = (selector: string): string => {
      const start = css.indexOf(`\n${selector} {`);
      expect(start, selector).toBeGreaterThanOrEqual(0);
      return css.slice(start, css.indexOf('}', start));
    };
    const light = scoped("[data-theme='light']");
    const dark = scoped("[data-theme='dark']");
    expect(light).toContain(`--mx-color-background: ${themes.light.color.background};`);
    expect(light).toContain('color-scheme: light;');
    expect(light).not.toContain('--mx-space-unit');
    expect(dark).toContain(`--mx-color-background: ${themes.dark.color.background};`);
    expect(dark).toContain('color-scheme: dark;');
    // shadcn aliases resolve where declared: each theme boundary redeclares them.
    for (const block of [light, dark]) expect(block).toContain('--primary: var(--mx-color-primary);');
  });
});

describe('shadcn compatibility aliases', () => {
  it('keeps --primary, --background, --radius, … pointing at the tokens', () => {
    const css = renderTokensCss();
    for (const name of Object.keys(themes.light.color)) {
      const kebab = name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
      expect(css).toContain(`  --${kebab}: var(--mx-color-${kebab});`);
    }
    expect(css).toContain('  --radius: var(--mx-radius-lg);');
    expect(css).toContain('  --chart-1: var(--mx-chart-1);');
  });
});
