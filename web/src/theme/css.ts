// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Renders tokens.ts as CSS custom properties (tokens.css). Every token is a
 * `--mx-<group>-<name>` variable; the `@theme inline` block exposes them to
 * Tailwind utilities (`bg-primary`, `rounded-lg`, `shadow-md`, …).
 */
import { baseTokens, type ThemeTokens, themes as builtInThemes, type Themes } from './tokens';

const kebab = (s: string): string => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** CSS variables of the theme-independent tokens. */
export function baseVariables(): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [group, values] of Object.entries(baseTokens)) {
    for (const [name, value] of Object.entries(values)) vars[`--mx-${group}-${kebab(name)}`] = value;
  }
  return vars;
}

/** CSS variables of one theme. */
export function themeVariables(theme: ThemeTokens): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [name, value] of Object.entries(theme.color)) vars[`--mx-color-${kebab(name)}`] = value;
  theme.chart.forEach((value, i) => (vars[`--mx-chart-${i + 1}`] = value));
  for (const [name, value] of Object.entries(theme.map)) vars[`--mx-map-${kebab(name)}`] = value;
  for (const [name, value] of Object.entries(theme.elevation)) vars[`--mx-elevation-${name}`] = value;
  return vars;
}

/** All CSS variables for a theme: base tokens plus theme tokens. */
export function cssVariables(theme: ThemeTokens): Record<string, string> {
  return { ...baseVariables(), ...themeVariables(theme) };
}

const block = (selector: string, vars: Record<string, string>, indent = ''): string =>
  [
    `${indent}${selector} {`,
    ...Object.entries(vars).map(([k, v]) => `${indent}  ${k}: ${v};`),
    `${indent}}`,
  ].join('\n');

/** Tailwind theme keys bound to MapX variables. */
function tailwindMapping(theme: ThemeTokens): Record<string, string> {
  const map: Record<string, string> = {};
  for (const name of Object.keys(theme.color)) map[`--color-${kebab(name)}`] = `var(--mx-color-${kebab(name)})`;
  theme.chart.forEach((_, i) => (map[`--color-chart-${i + 1}`] = `var(--mx-chart-${i + 1})`));
  for (const name of Object.keys(baseTokens.radius)) map[`--radius-${name}`] = `var(--mx-radius-${name})`;
  map['--spacing'] = 'var(--mx-space-unit)';
  for (const name of Object.keys(baseTokens.font)) map[`--font-${name}`] = `var(--mx-font-${name})`;
  for (const name of Object.keys(baseTokens.text)) {
    map[`--text-${name}`] = `var(--mx-text-${name})`;
    map[`--text-${name}--line-height`] = `var(--mx-leading-${name})`;
  }
  for (const name of Object.keys(baseTokens.weight)) map[`--font-weight-${name}`] = `var(--mx-weight-${name})`;
  map['--shadow-xs'] = 'var(--mx-elevation-1)';
  map['--shadow-sm'] = 'var(--mx-elevation-1)';
  map['--shadow-md'] = 'var(--mx-elevation-2)';
  map['--shadow-lg'] = 'var(--mx-elevation-3)';
  return map;
}

/** shadcn/ui names (`var(--primary)`, `var(--radius)`) for components that read variables directly. */
function shadcnAliases(theme: ThemeTokens): Record<string, string> {
  const map: Record<string, string> = {};
  for (const name of Object.keys(theme.color)) map[`--${kebab(name)}`] = `var(--mx-color-${kebab(name)})`;
  theme.chart.forEach((_, i) => (map[`--chart-${i + 1}`] = `var(--mx-chart-${i + 1})`));
  map['--radius'] = 'var(--mx-radius-lg)';
  return map;
}

/** The full content of tokens.css. */
export function renderTokensCss(themes: Themes = builtInThemes): string {
  const light = { ...cssVariables(themes.light), ...shadcnAliases(themes.light), 'color-scheme': 'light' };
  const dark = { ...themeVariables(themes.dark), 'color-scheme': 'dark' };
  // Aliases (var(--primary)) resolve where they are declared, so every theme
  // boundary redeclares them; the root media block inherits those of :root.
  const darkScope = { ...themeVariables(themes.dark), ...shadcnAliases(themes.dark), 'color-scheme': 'dark' };
  const lightScope = { ...themeVariables(themes.light), ...shadcnAliases(themes.light), 'color-scheme': 'light' };
  return [
    '/* SPDX-License-Identifier: GPL-3.0-or-later */',
    '/* Generated from tokens.ts by `npm run tokens -w web`; do not edit. */',
    '',
    block(':root', light),
    '',
    '/* No explicit choice yet (before the app starts): follow the system. */',
    '@media (prefers-color-scheme: dark) {',
    block(":root:not([data-theme='light'])", dark, '  '),
    '}',
    '',
    '/* Explicit choice on <html>, or a region scoped with data-theme (component gallery). */',
    block(":root[data-theme='dark'],\n[data-theme='dark']", darkScope),
    '',
    block("[data-theme='light']", lightScope),
    '',
    block('@theme inline', tailwindMapping(themes.light)),
    '',
  ].join('\n');
}
