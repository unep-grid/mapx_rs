// SPDX-License-Identifier: GPL-3.0-or-later
// Local views of the open project (legacy `gj` views): files dropped on the
// map, kept in this browser (db.ts), listed first in the views list. The
// list holds no features: they are read when a view is shown (tiles made in
// a worker, tiles.ts) or sent.
import type { ViewItem } from '@/views/types';

import type { LocalRecord, LocalViewsDb } from './db';
import type { LocalPacked } from './parse';

export interface LocalViews {
  subscribe(listener: () => void): () => void;
  /** The local views of the shown project, newest first. */
  getSnapshot(): readonly ViewItem[];
  /** Shows the local views of `project` (none: null). */
  setProject(project: string | null): void;
  /** Adds a parsed file to `project` (the shown one); the view, and whether it is kept across reloads. */
  add(
    project: string,
    filename: string,
    data: LocalPacked,
  ): Promise<{ view: ViewItem; kept: boolean } | null>;
  /** A view's features (GeoJSON text); null when they are gone. */
  data(id: string): Promise<Blob | null>;
  /** Removes a local view; false when this browser could not (it is listed again). */
  remove(id: string): Promise<boolean>;
}

/** Legacy `MX-GJ-` and ten characters. */
export function localViewId(random: () => number = Math.random): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let id = 'MX-GJ-';
  for (let i = 0; i < 10; i++) id += chars[Math.floor(random() * chars.length)];
  return id;
}

/** A file name without its extension: the title. */
export const titleOf = (filename: string): string => {
  const dot = filename.lastIndexOf('.');
  return (dot > 0 ? filename.slice(0, dot) : filename).trim() || filename;
};

/** The list item of a stored local view. */
export function localViewItem(r: LocalRecord): ViewItem {
  const [lng1, lat1, lng2, lat2] = r.data.extent;
  return {
    id: r.id,
    versionId: '0',
    type: 'gj',
    title: { en: r.title },
    abstract: { en: r.data.filename },
    collections: [],
    extent: { lng1, lat1, lng2, lat2 },
    isPublic: false,
    modifiedAt: r.data.addedAt,
    projectId: r.project,
    editable: true,
    metadataCheck: null,
    vector: null,
    raster: null,
    local: r.data,
  };
}

export function createLocalViews(
  db: LocalViewsDb | null,
  now: () => number = Date.now,
): LocalViews {
  let views: readonly ViewItem[] = [];
  let shown: string | null = null;
  /** Views this browser could not keep, by project: shown again for the session. */
  const session = new Map<string, ViewItem[]>();
  /** Features of the session views. */
  const blobs = new Map<string, Blob>();
  const dataOf = async (id: string): Promise<Blob | null> =>
    blobs.get(id) ?? (db ? db.data(id).catch(() => null) : null);
  const listeners = new Set<() => void>();
  const set = (next: readonly ViewItem[]) => {
    views = next;
    for (const l of listeners) l();
  };
  const newestFirst = (list: ViewItem[]) =>
    list.sort((a, b) => (b.modifiedAt ?? 0) - (a.modifiedAt ?? 0));
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => views,
    setProject(project) {
      if (project === shown) return;
      shown = project;
      set(project ? [...(session.get(project) ?? [])] : []);
      if (!project || !db) return;
      db.list(project).then(
        (records) => {
          if (shown !== project) return;
          // Views added while the list was read, and session ones, stay.
          const ids = new Set(views.map((v) => v.id));
          set(newestFirst([...views, ...records.map(localViewItem).filter((v) => !ids.has(v.id))]));
        },
        () => {},
      );
    },
    async add(project, filename, data) {
      if (project !== shown) return null;
      const { blob, ...summary } = data;
      const record: LocalRecord = {
        id: localViewId(),
        project,
        title: titleOf(filename),
        data: { ...summary, filename, addedAt: now() },
      };
      let kept = false;
      if (db) {
        try {
          await db.put(record, blob);
          kept = true;
        } catch {
          // Quota or a private mode: shown for the session.
        }
      }
      const view = localViewItem(record);
      if (!kept) {
        session.set(project, [view, ...(session.get(project) ?? [])]);
        blobs.set(view.id, blob);
      }
      if (project !== shown) return null;
      set([view, ...views]);
      return { view, kept };
    },
    data: dataOf,
    async remove(id) {
      const view = views.find((v) => v.id === id);
      for (const [project, list] of session) {
        if (list.some((v) => v.id === id)) {
          session.set(
            project,
            list.filter((v) => v.id !== id),
          );
          blobs.delete(id);
          set(views.filter((v) => v.id !== id));
          return true;
        }
      }
      if (!view) return true;
      set(views.filter((v) => v.id !== id));
      try {
        await db?.remove(id);
        return true;
      } catch {
        // Still in this browser: listed again.
        if (shown === view.projectId && !views.some((v) => v.id === id))
          set(newestFirst([...views, view]));
        return false;
      }
    },
  };
}
