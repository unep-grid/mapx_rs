// SPDX-License-Identifier: GPL-3.0-or-later
// Which views are on the map: a small store outside React (read with
// useSyncExternalStore), so the map follows the panel and not the reverse.
import { createContext, useContext } from 'react';

import type { LocalViews } from '@/local-views/store';
import type { CogStyle } from '@/map/cog-style';
import type { VectorSpec } from '@/map/vector-style';

import type { ViewFilters } from './filter-store';
import type { ListStore } from './list-store';
import type { ViewItem } from './types';
import type { ZartiglSpec } from '../zartigl/spec';

export interface ActiveViews {
  subscribe(listener: () => void): () => void;
  /** Active view ids in order of activation; a new array on every change. */
  getSnapshot(): readonly string[];
  toggle(id: string): void;
  set(id: string, on: boolean): void;
  /** Keeps only the active ids in `listed` (a new list arrived). */
  retain(listed: ReadonlySet<string>): void;
}

export function createActiveViews(initial: readonly string[] = []): ActiveViews {
  let ids: readonly string[] = [...new Set(initial)];
  const listeners = new Set<() => void>();
  const set = (id: string, on: boolean) => {
    if (ids.includes(id) === on) return;
    ids = on ? [...ids, id] : ids.filter((x) => x !== id);
    for (const l of listeners) l();
  };
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => ids,
    toggle: (id) => set(id, !ids.includes(id)),
    set,
    retain(listed) {
      const kept = ids.filter((id) => listed.has(id));
      if (kept.length === ids.length) return;
      ids = kept;
      for (const l of listeners) l();
    },
  };
}

/**
 * Windows open at once, by key (one per item: a view's table, metadata or
 * editor; legacy had one at a time, a Shiny limit); the
 * same key opened again asks its window for the focus (`request` grows).
 */
export interface OpenWindows {
  subscribe(listener: () => void): () => void;
  getSnapshot(): readonly { key: string; request: number }[];
  open(key: string): void;
  close(key: string): void;
  closeAll(): void;
}

export function createOpenWindows(): OpenWindows {
  let open: readonly { key: string; request: number }[] = [];
  const listeners = new Set<() => void>();
  const set = (next: readonly { key: string; request: number }[]) => {
    open = next;
    for (const l of listeners) l();
  };
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => open,
    open(key) {
      const at = open.find((w) => w.key === key);
      set(
        at
          ? open.map((w) => (w.key === key ? { key, request: w.request + 1 } : w))
          : [...open, { key, request: 0 }],
      );
    },
    close(key) {
      if (open.some((w) => w.key === key)) set(open.filter((w) => w.key !== key));
    },
    closeAll() {
      if (open.length) set([]);
    },
  };
}

/** The key of a metadata window: a view read in a project. */
export const metaKey = (project: string, view: string): string => `${project}\n${view}`;

export function parseMetaKey(key: string): { project: string; view: string } | null {
  const at = key.indexOf('\n');
  return at > 0 ? { project: key.slice(0, at), view: key.slice(at + 1) } : null;
}

/**
 * Views added from the catalog for the session (legacy temporary views),
 * newest first, for one project: another project drops them, and a view
 * asked for a project no longer shown is not added.
 */
export interface TemporaryViews {
  subscribe(listener: () => void): () => void;
  getSnapshot(): readonly ViewItem[];
  /** The project shown; another one drops the views. */
  setProject(project: string | null): void;
  /** Adds `view` to `project`'s list; false when that project is no longer shown. */
  add(project: string, view: ViewItem): boolean;
  remove(id: string): void;
}

export function createTemporaryViews(): TemporaryViews {
  let views: readonly ViewItem[] = [];
  let shown: string | null = null;
  const listeners = new Set<() => void>();
  const set = (next: readonly ViewItem[]) => {
    views = next;
    for (const l of listeners) l();
  };
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => views,
    setProject(project) {
      if (project === shown) return;
      shown = project;
      if (views.length > 0) set([]);
    },
    add(project, view) {
      if (project !== shown) return false;
      if (!views.some((v) => v.id === view.id)) set([{ ...view, temporary: true }, ...views]);
      return true;
    },
    remove: (id) => views.some((v) => v.id === id) && set(views.filter((v) => v.id !== id)),
  };
}

/**
 * Unsaved live style previews (a vector style, a raster style) keyed by view id: when a style editor
 * window is open, changes update the map and legend in real time without
 * waiting for a save.
 */
/** What a style window previews: its view type applies it (view-types, `preview`). */
export type StylePreview = VectorSpec | CogStyle | ZartiglSpec;

export interface StylePreviews {
  subscribe(listener: () => void): () => void;
  getSnapshot(): ReadonlyMap<string, StylePreview>;
  set(viewId: string, spec: StylePreview): void;
  clear(viewId: string): void;
  clearAll(): void;
}

export function createStylePreviews(): StylePreviews {
  let map: ReadonlyMap<string, StylePreview> = new Map();
  const listeners = new Set<() => void>();
  const emit = (next: Map<string, StylePreview>) => {
    map = next;
    for (const l of listeners) l();
  };
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => map,
    set(viewId, spec) {
      const next = new Map(map);
      next.set(viewId, spec);
      emit(next);
    },
    clear(viewId) {
      if (!map.has(viewId)) return;
      const next = new Map(map);
      next.delete(viewId);
      emit(next);
    },
    clearAll() {
      if (map.size === 0) return;
      emit(new Map());
    },
  };
}

export interface ViewsState {
  /** Null while the list loads. */
  views: readonly ViewItem[] | null;
  /** The last load failed (the list is then empty). */
  error: boolean;
  active: ActiveViews;
  /** Filters and opacity of the active views. */
  filters: ViewFilters;
  /** The open attribute tables, by view id. */
  table: OpenWindows;
  /** The order of the list (list-store.ts). */
  list: ListStore;
  /** Views added from the catalog for the session. */
  temporary: TemporaryViews;
  /** Files dropped on the map, kept in this browser per project (local-views/). */
  local: LocalViews;
  /** The open metadata windows: `metaKey(project, view)` (a catalog view may be of another project). */
  metadata: OpenWindows;
  /** The project the list belongs to; null for a fixed list. */
  project: string | null;
  /** The open view editors: `metaKey(project, view)`, several at once. */
  editors: OpenWindows;
  /** The open code windows of custom code views, as the editors. */
  codeEditors: OpenWindows;
  /** The open style windows of vector views, as the editors. */
  styleEditors: OpenWindows;
  /** Unsaved live vector style previews keyed by view id. */
  stylePreviews: StylePreviews;
  /** Reads the project's views again (after a save); the list stays on screen until the answer. */
  reload: () => void;
}

export const ViewsContext = createContext<ViewsState | null>(null);

export function useViews(): ViewsState {
  const state = useContext(ViewsContext);
  if (!state) throw new Error('useViews must be used inside a ViewsProvider');
  return state;
}
