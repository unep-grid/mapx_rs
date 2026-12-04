// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { UI_KEYS } from '@/mapx-style/css';

import { DERIVED_TOKENS, FIXED_TOKENS, RETIRED_TOKENS, UI_TOKENS } from './tokens';

const src = path.resolve(import.meta.dirname, '..');
const css = readFileSync(path.join(src, 'index.css'), 'utf8');
const theme = css.slice(css.indexOf('@theme inline {'));
/** `--color-<name>: <value>;` of the Tailwind theme, comments aside. */
const colors = new Map(
  [
    ...theme
      .slice(0, theme.indexOf('\n}'))
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .matchAll(/--color-([\w-]+):\s*([^;]+);/g),
  ].map(([, name = '', value = '']): [string, string] => [
    name,
    value
      .replace(/\s+/g, ' ')
      .replace(/\( | \)/g, (m) => m.trim())
      .trim(),
  ]),
);

describe('theme tokens', () => {
  it('binds each used theme key to exactly one Tailwind name', () => {
    for (const key of UI_KEYS) {
      const names = [...colors].filter(([, v]) => v === `var(--${key})`).map(([n]) => n);
      expect({ key, names }).toEqual({ key, names: UI_TOKENS[key] ? [UI_TOKENS[key]] : [] });
    }
  });

  it('has no other colour than the theme names, their derivations and the fixed ones', () => {
    const known = new Set<string>([
      ...Object.values(UI_TOKENS).filter((n): n is string => n !== null),
      ...DERIVED_TOKENS,
      ...FIXED_TOKENS,
    ]);
    expect([...colors.keys()].filter((n) => !known.has(n))).toEqual([]);
    expect([...known].filter((n) => !colors.has(n))).toEqual([]);
  });

  it('derives by mixing variables only (no literal colour)', () => {
    for (const name of DERIVED_TOKENS) {
      const value = colors.get(name) ?? '';
      expect(value).toMatch(/^color-mix\(in srgb, /);
      const vars = value.match(/var\(--[\w-]+\)/g) ?? [];
      expect(vars.length).toBeGreaterThan(0);
      expect(
        value.replace(/var\(--[\w-]+\)|color-mix\(in srgb,|\d+%|transparent|[ ,()]/g, ''),
      ).toBe('');
    }
  });

  it('leaves no retired name in the sources', () => {
    const retired = new RegExp(
      `(?<![\\w-])(?:bg|text|border(?:-(?:[xytrblse]|bs|be))?|ring(?:-offset)?|inset-ring|inset-shadow|drop-shadow|text-shadow|shadow|outline|fill|stroke|decoration|divide|placeholder|caret|accent|from|via|to)-(?:${RETIRED_TOKENS.join('|')})(?![\\w-])|--color-(?:${RETIRED_TOKENS.join('|')})(?![\\w-])`,
    );
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const file = path.join(dir, entry);
        if (statSync(file).isDirectory()) walk(file);
        else if (/\.(tsx?|css)$/.test(entry) && !file.endsWith('tokens.test.ts')) {
          readFileSync(file, 'utf8')
            .split('\n')
            .forEach((line, i) => {
              if (retired.test(line)) hits.push(`${path.relative(src, file)}:${i + 1}`);
            });
        }
      }
    };
    walk(src);
    expect(hits).toEqual([]);
  });
});
