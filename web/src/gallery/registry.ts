// SPDX-License-Identifier: GPL-3.0-or-later
// Every gallery entry, found by file name: a new `*.gallery.tsx` is listed
// without any registration. Sources are read raw for the examples' code.
import { GALLERY_GROUPS, type GalleryEntry } from './entry';

const modules = import.meta.glob<{ default: GalleryEntry }>(['/src/**/*.gallery.tsx'], {
  eager: true,
});
const sources = import.meta.glob<string>(['/src/**/*.gallery.tsx'], {
  eager: true,
  query: '?raw',
  import: 'default',
});

export interface RegisteredEntry extends GalleryEntry {
  /** The entry file, from the web root (`/src/...`). */
  path: string;
  source: string;
}

const groupIndex = (e: GalleryEntry) => GALLERY_GROUPS.indexOf(e.group);

/** All entries: by group, then by name. */
export const ENTRIES: readonly RegisteredEntry[] = Object.entries(modules)
  .map(([path, m]) => ({ ...m.default, path, source: sources[path] ?? '' }))
  .sort((a, b) => groupIndex(a) - groupIndex(b) || a.name.localeCompare(b.name));

/**
 * The code of example `id`: its `// #region id` block, dedented. Null when
 * the region is missing, opened twice, not closed before another region
 * opens, or empty.
 */
export function exampleSource(source: string, id: string): string | null {
  const lines = source.split('\n');
  const opens = lines.flatMap((l, i) => (l.trim() === `// #region ${id}` ? [i] : []));
  if (opens.length !== 1) return null;
  const start = opens[0] ?? -1;
  const end = lines.findIndex((l, i) => i > start && /^\/\/ #(?:end)?region\b/.test(l.trim()));
  if (end < 0 || lines[end]?.trim() !== '// #endregion') return null;
  const body = lines.slice(start + 1, end);
  const indent = Math.min(
    ...body.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length),
  );
  const code = body
    .map((l) => l.slice(Number.isFinite(indent) ? indent : 0))
    .join('\n')
    .trim();
  return code || null;
}
