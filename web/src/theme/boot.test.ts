// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { createThemeController, preferences, STORAGE_KEY } from './controller';

const html = readFileSync(path.join(import.meta.dirname, '../../index.html'), 'utf8');
const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1] ?? '');

/** Run the inline boot script against a stored value and an OS preference. */
function boot(stored: string | null | Error, systemDark: boolean) {
  const root = document.documentElement;
  delete root.dataset.theme;
  root.style.colorScheme = '';
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => {
      if (stored instanceof Error) throw stored;
      return k === STORAGE_KEY ? stored : null;
    },
  });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(prefers-color-scheme: dark)' && systemDark }));
  new Function(inline[0] ?? '')();
  return { theme: root.dataset.theme, scheme: root.style.colorScheme };
}

describe('index.html boot script', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete document.documentElement.dataset.theme;
  });

  it('is a single inline script in <head>, before the app bundle', () => {
    expect(inline).toHaveLength(1);
    expect(html.indexOf('<script>')).toBeLessThan(html.indexOf('</head>'));
    expect(html.indexOf('<script>')).toBeLessThan(html.indexOf('src="/src/main.tsx"'));
  });

  it('uses the controller storage key and preference values', () => {
    expect(inline[0]).toContain(`'${STORAGE_KEY}'`);
    for (const p of preferences) expect(inline[0]).toContain(`'${p}'`);
  });

  const stored = [...preferences, null, 'sepia', new Error('blocked')] as const;
  it.each(stored.flatMap((s) => [false, true].map((dark) => [s, dark] as const)))(
    'stored %s, system dark %s: matches the controller',
    (value, dark) => {
      const expected = createThemeController({
        storage: {
          getItem: () => {
            if (value instanceof Error) throw value;
            return value;
          },
          setItem: () => undefined,
        },
        media: { matches: dark, addEventListener: () => undefined, removeEventListener: () => undefined },
        root: null,
      }).getState().theme;
      expect(boot(value, dark)).toEqual({ theme: expected, scheme: expected });
    },
  );
});
