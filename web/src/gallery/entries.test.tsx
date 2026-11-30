// SPDX-License-Identifier: GPL-3.0-or-later
// Guardrail: every export of the component library (`web/src/components/`) must
// be represented in /gallery, with unique ids and real files/exports.
import { GALLERY_GROUPS } from './entry';
import { moduleExports } from './exports';
import { ENTRIES } from './registry';

const library = import.meta.glob<string>(
  [
    '/src/components/**/*.{ts,tsx}',
    '!/src/components/**/*.test.{ts,tsx}',
    '!/src/components/**/*.gallery.tsx',
  ],
  { eager: true, query: '?raw', import: 'default' },
);

const fileOf = (path: string) => path.replace(/^\/src\//, '');

describe('MapX UI Gallery coverage', () => {
  it('has an entry covering every export of every library module', () => {
    const covered = new Map<string, Set<string>>();
    for (const e of ENTRIES) {
      const set = covered.get(e.file) ?? new Set<string>();
      for (const x of e.exports) set.add(x);
      covered.set(e.file, set);
    }
    const missing: string[] = [];
    for (const [path, source] of Object.entries(library)) {
      const file = fileOf(path);
      const { names, refused } = moduleExports(source);
      for (const form of refused) missing.push(`${file}: ${form} (name every export)`);
      for (const name of names) {
        if (!covered.get(file)?.has(name)) missing.push(`${file}: ${name}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('names real files and exports, unique ids, and at least one example per entry', () => {
    const files = new Set(Object.keys(library).map(fileOf));
    const ids = ENTRIES.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const e of ENTRIES) {
      expect(GALLERY_GROUPS).toContain(e.group);
      if (e.file.startsWith('components/')) {
        expect(files, `${e.id}: ${e.file}`).toContain(e.file);
        const names = moduleExports(library[`/src/${e.file}`] ?? '').names;
        for (const x of e.exports) expect(names, `${e.id}: export ${x}`).toContain(x);
      } else {
        expect(e.exports, `${e.id}: names no exports outside the library`).toEqual([]);
      }
      expect(e.examples.length, `${e.id}: examples`).toBeGreaterThan(0);
    }
  });
});
