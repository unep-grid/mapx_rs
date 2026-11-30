// SPDX-License-Identifier: GPL-3.0-or-later
// Every gallery entry, discovered automatically by file name: a new
// `*.gallery.tsx` is listed on /gallery without manual registration.
import { GALLERY_GROUPS, type GalleryEntry } from './entry';

const modules = import.meta.glob<{ default: GalleryEntry }>(['/src/**/*.gallery.tsx'], {
  eager: true,
});

export interface RegisteredEntry extends GalleryEntry {
  /** The entry file, from the web root (`/src/...`). */
  path: string;
}

const groupIndex = (e: GalleryEntry) => GALLERY_GROUPS.indexOf(e.group);

/** All entries: by group, then by name. */
export const ENTRIES: readonly RegisteredEntry[] = Object.entries(modules)
  .map(([path, m]) => ({ ...m.default, path }))
  .sort((a, b) => groupIndex(a) - groupIndex(b) || a.name.localeCompare(b.name));
