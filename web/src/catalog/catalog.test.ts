// SPDX-License-Identifier: GPL-3.0-or-later
// The catalog is complete and current: every export of the component library
// has an entry, every example has its code region, and docs/ui-catalog.md is
// the text the entries generate (`npm run catalog:md` rewrites it).
import { CATALOG_GROUPS } from './entry';
import { catalogMarkdown } from './markdown';
import { ENTRIES, exampleSource } from './registry';

const library = import.meta.glob<string>(
  [
    '/src/components/**/*.tsx',
    '!/src/components/**/*.test.tsx',
    '!/src/components/**/*.catalog.tsx',
  ],
  { eager: true, query: '?raw', import: 'default' },
);

const EXPORT_RE = /^export (?:function|const|class|interface|type) ([A-Za-z0-9_]+)/gm;

describe('MapX UI Catalog', () => {
  it('has an entry covering every export of every library component', () => {
    const covered = new Map<string, Set<string>>();
    for (const e of ENTRIES) {
      const set = covered.get(e.file) ?? new Set<string>();
      for (const x of e.exports) set.add(x);
      covered.set(e.file, set);
    }
    const missing: string[] = [];
    for (const [path, source] of Object.entries(library)) {
      const file = path.replace(/^\/src\//, '');
      for (const [, name] of source.matchAll(EXPORT_RE)) {
        if (!covered.get(file)?.has(name ?? '')) missing.push(`${file}: ${name}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('names real files and exports, unique ids, and code for every example', () => {
    const files = new Set(Object.keys(library).map((p) => p.replace(/^\/src\//, '')));
    const ids = ENTRIES.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const e of ENTRIES) {
      expect(CATALOG_GROUPS).toContain(e.group);
      if (e.group !== 'Foundations') {
        expect(files, `${e.id}: ${e.file}`).toContain(e.file);
        const source = library[`/src/${e.file}`] ?? '';
        for (const x of e.exports) {
          expect(source, `${e.id}: export ${x}`).toMatch(
            new RegExp(`^export (?:function|const|class|interface|type) ${x}\\b`, 'm'),
          );
        }
      }
      expect(e.examples.length, `${e.id}: examples`).toBeGreaterThan(0);
      for (const ex of e.examples) {
        expect(exampleSource(e.source, ex.id), `${e.id}: region ${ex.id}`).not.toBeNull();
      }
    }
  });

  it('is written out as docs/ui-catalog.md', async () => {
    await expect(catalogMarkdown(ENTRIES)).toMatchFileSnapshot('../../../docs/ui-catalog.md');
  });
});
