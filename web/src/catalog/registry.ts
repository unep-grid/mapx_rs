// SPDX-License-Identifier: GPL-3.0-or-later
// Every catalog entry, found by file name: a new `*.catalog.tsx` is listed
// without any registration. Sources are read raw for the examples' code.
import { CATALOG_GROUPS, type CatalogEntry } from './entry';

const modules = import.meta.glob<{ default: CatalogEntry }>(
  ['/src/components/**/*.catalog.tsx', '/src/catalog/foundations/*.catalog.tsx'],
  { eager: true },
);
const sources = import.meta.glob<string>(
  ['/src/components/**/*.catalog.tsx', '/src/catalog/foundations/*.catalog.tsx'],
  { eager: true, query: '?raw', import: 'default' },
);

export interface RegisteredEntry extends CatalogEntry {
  /** The entry file, from the web root (`/src/...`). */
  path: string;
  source: string;
}

const groupIndex = (e: CatalogEntry) => CATALOG_GROUPS.indexOf(e.group);

/** All entries: by group, then by name. */
export const ENTRIES: readonly RegisteredEntry[] = Object.entries(modules)
  .map(([path, m]) => ({ ...m.default, path, source: sources[path] ?? '' }))
  .sort((a, b) => groupIndex(a) - groupIndex(b) || a.name.localeCompare(b.name));

/** The code of example `id`: its `// #region id` block, dedented. */
export function exampleSource(source: string, id: string): string | null {
  const lines = source.split('\n');
  const start = lines.findIndex((l) => l.trim() === `// #region ${id}`);
  if (start < 0) return null;
  const end = lines.findIndex((l, i) => i > start && l.trim() === '// #endregion');
  if (end < 0) return null;
  const body = lines.slice(start + 1, end);
  const indent = Math.min(
    ...body.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length),
  );
  return body
    .map((l) => l.slice(Number.isFinite(indent) ? indent : 0))
    .join('\n')
    .trim();
}
