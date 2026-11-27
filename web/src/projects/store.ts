// SPDX-License-Identifier: GPL-3.0-or-later
// The current project and the project list (docs/projects.md): a small store
// outside React, read with useSyncExternalStore. The current project comes
// from the URL (?project=), else from the configured default; switching
// writes it in the URL. After a session change, roles and visibility change:
// `refresh` reloads both.
import { createContext, useContext, useSyncExternalStore } from 'react';

import type { Project, ProjectsApi } from './api';

export interface ProjectsState {
  status: 'loading' | 'ready';
  /** The open project; null when none is visible (no URL project, no default). */
  current: Project | null;
  /** The URL named a project the caller may not see (shown once, then cleared). */
  missing: string | null;
  list: Project[] | null;
  listStatus: 'idle' | 'loading' | 'ready' | 'error';
}

export interface ProjectStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): ProjectsState;
  start(): Promise<void>;
  /** Opens a visible project; false (nothing changes) when it is not. */
  switchTo(id: string): Promise<boolean>;
  refresh(): Promise<void>;
  loadList(): Promise<void>;
  /** At once in the state; undone when the API refuses. */
  setFavorite(id: string, favorite: boolean): Promise<boolean>;
  clearMissing(): void;
}

export interface ProjectStoreDeps {
  api: ProjectsApi;
  url?: () => string;
  navigate?: (url: string) => void;
}

export const PROJECT_PARAM = 'project';

export function createProjectStore({
  api,
  url = () => window.location.href,
  navigate = (next) => window.history.pushState(null, '', next),
}: ProjectStoreDeps): ProjectStore {
  let state: ProjectsState = { status: 'loading', current: null, missing: null, list: null, listStatus: 'idle' };
  const listeners = new Set<() => void>();
  const set = (patch: Partial<ProjectsState>) => {
    state = { ...state, ...patch };
    for (const l of listeners) l();
  };
  const writeUrl = (id: string | null) => {
    const next = new URL(url());
    if (id) next.searchParams.set(PROJECT_PARAM, id);
    else next.searchParams.delete(PROJECT_PARAM);
    if (next.href !== url()) navigate(next.href);
  };
  const patchProject = (id: string, patch: Partial<Project>) => {
    const apply = (p: Project) => (p.id === id ? { ...p, ...patch } : p);
    set({ current: state.current && apply(state.current), list: state.list && state.list.map(apply) });
  };

  /** The project to open: the one asked for when visible, else the default. */
  async function resolve(asked: string | null): Promise<void> {
    const found = asked ? await api.get(asked).catch(() => null) : null;
    if (found) {
      set({ status: 'ready', current: found });
      writeUrl(found.id);
      return;
    }
    const fallback = await api.defaultId().catch(() => null);
    const project = fallback ? await api.get(fallback).catch(() => null) : null;
    set({ status: 'ready', current: project, missing: asked && asked !== project?.id ? asked : state.missing });
    writeUrl(project?.id ?? null);
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => state,
    start: () => resolve(new URL(url()).searchParams.get(PROJECT_PARAM)),
    async switchTo(id) {
      const found = await api.get(id).catch(() => null);
      if (!found) return false;
      set({ current: found });
      writeUrl(found.id);
      return true;
    },
    async refresh() {
      await resolve(state.current?.id ?? new URL(url()).searchParams.get(PROJECT_PARAM));
      if (state.listStatus !== 'idle') await this.loadList();
    },
    async loadList() {
      set({ listStatus: 'loading' });
      try {
        set({ list: await api.list(), listStatus: 'ready' });
      } catch {
        set({ listStatus: 'error' });
      }
    },
    async setFavorite(id, favorite) {
      patchProject(id, { isFavorite: favorite });
      const ok = await api.setFavorite(id, favorite).catch(() => false);
      if (!ok) patchProject(id, { isFavorite: !favorite });
      return ok;
    },
    clearMissing: () => set({ missing: null }),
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

const NO_PROJECTS: ProjectsState = { status: 'ready', current: null, missing: null, list: null, listStatus: 'idle' };
const noop = () => () => {};

/** As `useProjects`, outside a ProjectsContext too (then: no project). */
export function useOptionalProjects(): ProjectsState {
  const store = useContext(ProjectsContext);
  return useSyncExternalStore(store?.subscribe ?? noop, store?.getSnapshot ?? (() => NO_PROJECTS));
}
