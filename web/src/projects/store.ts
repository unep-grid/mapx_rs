// SPDX-License-Identifier: GPL-3.0-or-later
// The current project and the project list (docs/projects.md): a small store
// outside React, read with useSyncExternalStore. The current project comes
// from the URL (?project=), else from the configured default; switching
// writes it in the URL. After a session change, roles and visibility change:
// `refresh` reloads both.
import { createContext, useContext, useSyncExternalStore } from 'react';

import type { Project, ProjectsApi } from './api';

export interface ProjectsState {
  /** `error`: the API failed (not a 404); the URL is kept for a retry. */
  status: 'loading' | 'ready' | 'error';
  /** The open project; null when none is visible (no URL project, no default). */
  current: Project | null;
  /** The URL named a project the caller may not see (shown once, then cleared). */
  missing: string | null;
  list: Project[] | null;
  listStatus: 'idle' | 'loading' | 'ready' | 'error';
  /** Projects whose favourite change awaits the API: their star waits too. */
  pendingFavorites: ReadonlySet<string>;
}

export interface ProjectStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): ProjectsState;
  /** Opens the project of the URL (start, back and forward). */
  start(): Promise<void>;
  /** Opens a visible project; false (nothing changes) when it is not, or a newer navigation won. */
  switchTo(id: string): Promise<boolean>;
  /** After a session change: drops what the previous caller could see, then reloads. */
  refresh(): Promise<void>;
  loadList(): Promise<void>;
  /** At once in the state; undone when the API refuses; false when one is pending. */
  setFavorite(id: string, favorite: boolean): Promise<boolean>;
  clearMissing(): void;
  /** Reads one project again after an edit (settings): updates it where shown; no navigation. */
  reloadProject(id: string): Promise<void>;
}

export type NavigateMode = 'push' | 'replace';

export interface ProjectStoreDeps {
  api: ProjectsApi;
  url?: () => string;
  /** `push`: a project the user chose (a history entry); `replace`: a correction. */
  navigate?: (url: string, mode: NavigateMode) => void;
}

export const PROJECT_PARAM = 'project';

const browserNavigate = (next: string, mode: NavigateMode) =>
  mode === 'push'
    ? window.history.pushState(null, '', next)
    : window.history.replaceState(null, '', next);

export function createProjectStore({
  api,
  url = () => window.location.href,
  navigate = browserNavigate,
}: ProjectStoreDeps): ProjectStore {
  let state: ProjectsState = {
    status: 'loading',
    current: null,
    missing: null,
    list: null,
    listStatus: 'idle',
    pendingFavorites: new Set(),
  };
  /** Navigations (start, switch, refresh): only the latest may change the state. */
  let navigation = 0;
  /** List loads: a load overtaken by another, or by a session change, is dropped. */
  let listing = 0;
  const listeners = new Set<() => void>();
  const set = (patch: Partial<ProjectsState>) => {
    state = { ...state, ...patch };
    for (const l of listeners) l();
  };
  const writeUrl = (id: string | null, mode: NavigateMode) => {
    const next = new URL(url());
    if (id) next.searchParams.set(PROJECT_PARAM, id);
    else next.searchParams.delete(PROJECT_PARAM);
    if (next.href !== url()) navigate(next.href, mode);
  };
  const patchProject = (id: string, patch: Partial<Project>) => {
    const apply = (p: Project) => (p.id === id ? { ...p, ...patch } : p);
    set({
      current: state.current && apply(state.current),
      list: state.list && state.list.map(apply),
    });
  };

  /**
   * Opens `asked` when visible, else the default project, correcting the URL
   * in place. A failed request (not a 404) keeps the URL and reports an error.
   */
  async function resolve(asked: string | null): Promise<void> {
    const ticket = ++navigation;
    try {
      const found = asked ? await api.get(asked) : null;
      if (ticket !== navigation) return;
      if (found) {
        set({ status: 'ready', current: found });
        writeUrl(found.id, 'replace');
        return;
      }
      const fallback = await api.defaultId();
      const project = fallback ? await api.get(fallback) : null;
      if (ticket !== navigation) return;
      set({
        status: 'ready',
        current: project,
        missing: asked && asked !== project?.id ? asked : state.missing,
      });
      writeUrl(project?.id ?? null, 'replace');
    } catch {
      if (ticket === navigation) set({ status: 'error' });
    }
  }

  async function loadList(): Promise<void> {
    const ticket = ++listing;
    set({ listStatus: 'loading' });
    try {
      const list = await api.list();
      if (ticket === listing) set({ list, listStatus: 'ready' });
    } catch {
      if (ticket === listing) set({ listStatus: 'error' });
    }
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => state,
    start: () => resolve(new URL(url()).searchParams.get(PROJECT_PARAM)),
    async switchTo(id) {
      const ticket = ++navigation;
      const found = await api.get(id).catch(() => null);
      if (!found || ticket !== navigation) return false;
      set({ status: 'ready', current: found });
      writeUrl(found.id, 'push');
      return true;
    },
    async refresh() {
      const asked = state.current?.id ?? new URL(url()).searchParams.get(PROJECT_PARAM);
      const hadList = state.listStatus !== 'idle';
      // Nothing of the previous caller stays on screen, nor arrives late.
      listing += 1;
      set({
        status: 'loading',
        current: null,
        list: null,
        listStatus: hadList ? 'loading' : 'idle',
        pendingFavorites: new Set(),
      });
      await resolve(asked);
      if (hadList) await loadList();
    },
    loadList,
    async setFavorite(id, favorite) {
      if (state.pendingFavorites.has(id)) return false;
      set({ pendingFavorites: new Set([...state.pendingFavorites, id]) });
      patchProject(id, { isFavorite: favorite });
      const ok = await api.setFavorite(id, favorite).catch(() => false);
      if (!ok) patchProject(id, { isFavorite: !favorite });
      const pending = new Set(state.pendingFavorites);
      pending.delete(id);
      set({ pendingFavorites: pending });
      return ok;
    },
    clearMissing: () => set({ missing: null }),
    async reloadProject(id) {
      const found = await api.get(id).catch(() => null);
      if (found) patchProject(id, found);
    },
  };
}

export const ProjectsContext = createContext<ProjectStore | null>(null);

export function useProjectStore(): ProjectStore {
  const s = useContext(ProjectsContext);
  if (!s) throw new Error('useProjectStore outside ProjectsContext');
  return s;
}

/** The store's state, re-rendering on every change. */
export function useProjects(): ProjectsState {
  const store = useProjectStore();
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

const NO_PROJECTS: ProjectsState = {
  status: 'ready',
  current: null,
  missing: null,
  list: null,
  listStatus: 'idle',
  pendingFavorites: new Set(),
};
const noop = () => () => {};

/** As `useProjects`, outside a ProjectsContext too (then: no project). */
export function useOptionalProjects(): ProjectsState {
  const store = useContext(ProjectsContext);
  return useSyncExternalStore(store?.subscribe ?? noop, store?.getSnapshot ?? (() => NO_PROJECTS));
}

/** The store when a provider is present (components also shown without one). */
export function useOptionalProjectStore(): ProjectStore | null {
  return useContext(ProjectsContext);
}
