// SPDX-License-Identifier: GPL-3.0-or-later
// The gallery is complete and current: every export of the component library
// has an entry, every example has its code region, and docs/ui-gallery.md is
// the text the entries generate (`npm run gallery:md -w web` rewrites it).
import { render } from '@testing-library/react';

import { TooltipProvider } from '@/components/ui/tooltip';
import { ThemeProvider } from '@/theme/ThemeProvider';

import { GALLERY_GROUPS } from './entry';
import { moduleExports } from './exports';
import { type ExampleStates, galleryMarkdown } from './markdown';
import { ENTRIES, exampleSource } from './registry';

const library = import.meta.glob<string>(
  [
    '/src/components/**/*.{ts,tsx}',
    '!/src/components/**/*.test.{ts,tsx}',
    '!/src/components/**/*.gallery.tsx',
  ],
  { eager: true, query: '?raw', import: 'default' },
);

const fileOf = (path: string) => path.replace(/^\/src\//, '');

describe('MapX UI Gallery', () => {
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

  it('names real files and exports, unique ids, and code for every example', () => {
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
      for (const ex of e.examples) {
        expect(exampleSource(e.source, ex.id), `${e.id}: region ${ex.id}`).toBeTruthy();
      }
    }
  });

  it('is written out as docs/ui-gallery.md, with the state ids each example renders', async () => {
    // The states are listed in the text: a state a change drops shows in its diff.
    const states = new Map<string, string[]>();
    for (const e of ENTRIES) {
      for (const ex of e.examples) {
        const view = render(
          <ThemeProvider>
            <TooltipProvider>{ex.render()}</TooltipProvider>
          </ThemeProvider>,
        );
        const ids = [...view.container.querySelectorAll('[data-state-id]')].map(
          (el) => el.getAttribute('data-state-id') ?? '',
        );
        states.set(`${e.id}/${ex.id}`, ids);
        view.unmount();
      }
    }
    const all: ExampleStates = states;
    await expect(galleryMarkdown(ENTRIES, all)).toMatchFileSnapshot('../../../docs/ui-gallery.md');
  });
});
