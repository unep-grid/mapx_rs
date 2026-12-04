// SPDX-License-Identifier: GPL-3.0-or-later
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type * as React from 'react';

import { SessionContext } from '@/auth/session';
import { useMap } from '@/map/context';
import { useOptionalProjects } from '@/projects/store';

import { indexedDbLocalViews, type LocalViewsDb } from '@/local-views/db';
import { connectLocalTiles } from '@/local-views/protocol';
import { createLocalViews } from '@/local-views/store';
import { onUploadDone } from '@/notifications/server-jobs';

import { decodeViews } from './decode';
import { tileUrl, VIEW_PALETTE, ViewLayers } from './map-layers';
import { fetchProjectViews, loadFixture, viewsFixture, viewsOpenParam } from './source';
import { createViewFilters, type ViewFilters } from './filter-store';
import { createListStore, type ListStore } from './list-store';
import {
  type ActiveViews,
  createActiveViews,
  createOpenWindows,
  createStylePreviews,
  createTemporaryViews,
  ViewsContext,
  type ViewsState,
} from './store';
import type { ViewItem } from './types';
import { viewType } from './view-types';

export interface ViewsProviderProps {
  children: React.ReactNode;
  /** A fixed list, untrusted JSON (tests; the dev fixture, see source.ts). Default: the views of the current project. */
  load?: () => Promise<unknown>;
  /** The views of a project, untrusted JSON (default: the API). */
  loadProject?: (id: string, signal: AbortSignal) => Promise<unknown>;
  /** Where local views (dropped files) are kept (default: IndexedDB; none: for the session). */
  localDb?: LocalViewsDb | null;
}

interface Loaded {
  /** Fixed list, or caller and project the list belongs to. */
  key: string | null;
  views: readonly ViewItem[] | null;
  error: boolean;
}

/** In the dev and e2e servers, `?views=` asks for the fixture instead of the API (source.ts). */
function devFixture(): (() => Promise<unknown>) | undefined {
  const asked = viewsFixture(window.location.search, import.meta.env.DEV);
  return asked ? () => loadFixture(asked.size) : undefined;
}

/**
 * Loads and decodes the views, holds which are active, keeps the map in
 * step. Without `load`, the views are those of the current project: loaded
 * again when the project changes (the map starts empty) and when the project
 * store reloads after a sign-in or sign-out (the active views still listed
 * stay on).
 */
export function ViewsProvider({
  children,
  load: given,
  loadProject = fetchProjectViews,
  localDb,
}: ViewsProviderProps) {
  // Read once: the source of a fixed list does not change while mounted.
  const [load] = useState(() => given ?? devFixture());
  const [active] = useState(() => createActiveViews());
  const [filters] = useState(() => createViewFilters());
  const [table] = useState(() => createOpenWindows());
  const [metadata] = useState(() => createOpenWindows());
  const [editors] = useState(() => createOpenWindows());
  const [codeEditors] = useState(() => createOpenWindows());
  const [styleEditors] = useState(() => createOpenWindows());
  const [stylePreviews] = useState(() => createStylePreviews());
  const previewSpecs = useSyncExternalStore(stylePreviews.subscribe, stylePreviews.getSnapshot);
  const [list] = useState(() => createListStore());
  const [temporary] = useState(() => createTemporaryViews());
  const temporaryViews = useSyncExternalStore(temporary.subscribe, temporary.getSnapshot);
  // Without IndexedDB, local views are shown for the session only (and said so).
  const [local] = useState(() =>
    createLocalViews(localDb === undefined ? indexedDbLocalViews() : localDb),
  );
  const localViews = useSyncExternalStore(local.subscribe, local.getSnapshot);
  const [loaded, setLoaded] = useState<Loaded>({ key: null, views: null, error: false });
  /** Bumped when an upload of the project ends: its new view is read. */
  const [reloads, setReloads] = useState(0);
  const projects = useOptionalProjects();
  const caller = useCallerKey();
  // Another caller (sign-in, sign-out, another account): what the last one
  // opened (a table, metadata) closes; their answers are not this caller's.
  useEffect(() => {
    table.closeAll();
    metadata.closeAll();
    editors.closeAll();
    codeEditors.closeAll();
    styleEditors.closeAll();
    stylePreviews.clearAll();
  }, [caller, table, metadata, editors, codeEditors, styleEditors, stylePreviews]);
  // What to show: null waits (the project store is loading), "" is no
  // project, undefined keeps what is shown (the project store failed).
  const project = load
    ? null
    : projects.status === 'loading'
      ? null
      : projects.status === 'ready'
        ? (projects.current?.id ?? '')
        : undefined;
  // A list belongs to a project and a caller: another one is not shown, even for a moment.
  const wanted = load ? FIXED : project ? `${caller}|${project}` : null;
  const shownProject = useRef<string | null>(null);
  /** The views of a direct link (`viewsOpen`), put on the map with the first project shown. */
  const toOpen = useRef<string[] | null>(
    typeof window === 'undefined' ? null : viewsOpenParam(window.location.search),
  );

  useEffect(() => {
    if (!load) return;
    let current = true;
    load().then(
      (body) => {
        if (!current) return;
        const { views: raw, state } = splitBody(body);
        const views = decodeViews(raw);
        list.load(
          null,
          state,
          views.map((v) => v.id),
        );
        setLoaded({ key: FIXED, views, error: false });
      },
      () => current && setLoaded({ key: FIXED, views: [], error: true }),
    );
    return () => {
      current = false;
    };
  }, [load, list]);

  useEffect(() => {
    if (load || project === null || project === undefined) return;
    // Another project starts with an empty map.
    if (project !== shownProject.current) {
      active.retain(new Set());
      // Temporary and local views belong to the project they were added to.
      temporary.setProject(project);
      local.setProject(project);
      // Its windows (tables, metadata, editors) belong to it too.
      table.closeAll();
      metadata.closeAll();
      editors.closeAll();
      codeEditors.closeAll();
      styleEditors.closeAll();
      stylePreviews.clearAll();
      shownProject.current = project;
    }
    if (!wanted) return;
    const abort = new AbortController();
    void reloads;
    loadProject(project, abort.signal).then(
      (body) => {
        if (abort.signal.aborted) return;
        const { views: raw, state } = splitBody(body);
        const views = decodeViews(raw);
        list.load(
          project,
          state,
          views.map((v) => v.id),
        );
        // The temporary and local views of this project stay on (a reload after a sign-in).
        active.retain(
          new Set([
            ...views.map((v) => v.id),
            ...temporary.getSnapshot().map((v) => v.id),
            ...local.getSnapshot().map((v) => v.id),
          ]),
        );
        // Only in the project of the link (another one may show first: a default, a fallback).
        const linked =
          typeof window === 'undefined'
            ? null
            : new URLSearchParams(window.location.search).get('project');
        if (toOpen.current && linked === project) {
          const open = toOpen.current;
          toOpen.current = null;
          for (const id of open) if (views.some((v) => v.id === id)) active.set(id, true);
        }
        setLoaded({ key: wanted, views, error: false });
      },
      () => {
        if (!abort.signal.aborted) {
          list.load(project, null, []);
          setLoaded({ key: wanted, views: [], error: true });
        }
      },
    );
    return () => abort.abort();
  }, [
    load,
    project,
    wanted,
    loadProject,
    active,
    list,
    temporary,
    local,
    table,
    metadata,
    editors,
    codeEditors,
    styleEditors,
    stylePreviews,
    reloads,
  ]);
  useEffect(() => onUploadDone((p) => p === project && setReloads((n) => n + 1)), [project]);
  const reload = useCallback(() => setReloads((n) => n + 1), []);

  // The project store failed: keep the list only if it is this caller's.
  const kept = project === undefined && loaded.key?.startsWith(`${caller}|`);
  // The project of the list on screen: kept while the project store reports an error.
  const listProject =
    loaded.key && loaded.key !== FIXED
      ? loaded.key.slice(loaded.key.indexOf('|') + 1) || null
      : null;
  const shown: Pick<Loaded, 'views' | 'error'> =
    project === ''
      ? NONE
      : project === undefined
        ? kept
          ? loaded
          : FAILED
        : loaded.key === wanted
          ? loaded
          : LOADING;
  // The list on screen is this caller's for its project: the one asked for, or
  // the one kept while the project store reports an error. Local and temporary
  // views, and adding to the project, go only with it.
  const ownList = !load && shown === loaded && (loaded.key === wanted || Boolean(kept));
  const shownProjectId = load
    ? null
    : project === undefined
      ? kept
        ? listProject
        : null
      : project || null;
  const shownLocalIds = useMemo(
    () =>
      ownList ? localViews.filter((v) => v.projectId === shownProjectId).map((v) => v.id) : [],
    [ownList, localViews, shownProjectId],
  );
  useEffect(() => {
    list.syncLocal(shownLocalIds);
  }, [list, shownLocalIds]);
  // The list with the local views first, then the temporary ones (those already in the project left out),
  // with any unsaved live vector style previews overlaid so both map and legend update in real time.
  const views = useMemo(() => {
    // Of the project on screen only (the local store may already show the next one).
    const locals = ownList ? localViews.filter((v) => v.projectId === shownProjectId) : [];
    // A fixed list (tests, the fixture) has no caller to check.
    const temps = load || ownList ? temporaryViews : [];
    if (!shown.views) return shown.views;
    const listed = new Set(shown.views.map((v) => v.id));
    const combined =
      temps.length === 0 && locals.length === 0
        ? shown.views
        : [...locals, ...temps.filter((v) => !listed.has(v.id)), ...shown.views];
    if (previewSpecs.size === 0) return combined;
    return combined.map((v) => {
      const preview = previewSpecs.get(v.id);
      const apply = viewType(v.type).preview;
      return preview && apply ? apply(v, preview) : v;
    });
  }, [shown.views, temporaryViews, localViews, ownList, load, shownProjectId, previewSpecs]);
  const value = useMemo<ViewsState>(
    () => ({
      views,
      error: shown.error,
      active,
      filters,
      table,
      metadata,
      editors,
      codeEditors,
      styleEditors,
      stylePreviews,
      list,
      temporary,
      local,
      project: shownProjectId,
      reload,
    }),
    [
      views,
      shown.error,
      active,
      filters,
      table,
      metadata,
      editors,
      codeEditors,
      styleEditors,
      stylePreviews,
      list,
      temporary,
      local,
      shownProjectId,
      reload,
    ],
  );
  return (
    <ViewsContext value={value}>
      <ViewLayersSync
        views={views}
        active={active}
        filters={filters}
        list={list}
        project={shownProjectId}
        localData={local.data}
      />
      {children}
    </ViewsContext>
  );
}

const FIXED = 'fixed';

/** A list answer: `{views, state}` (the API), or the views alone (a fixture). */
function splitBody(body: unknown): { views: unknown; state: unknown } {
  if (typeof body === 'object' && body !== null && !Array.isArray(body) && 'views' in body) {
    return {
      views: (body as { views: unknown }).views,
      state: (body as { state?: unknown }).state ?? null,
    };
  }
  return { views: body, state: null };
}
const NONE = { views: [], error: false } as const;
const LOADING = { views: null, error: false } as const;
const FAILED = { views: [], error: true } as const;

/** Who calls the API: the views of a project differ by caller (grants by user id). */
function useCallerKey(): string {
  const session = useContext(SessionContext);
  const state = useSyncExternalStore(
    session?.subscribe ?? noSubscribe,
    () => session?.getSnapshot() ?? null,
  );
  if (!state) return 'none';
  return state.status === 'signed_in' ? `user:${state.user.id}` : state.status;
}

const noSubscribe = () => () => {};

/** Layers of the active views on the shared map (map-layers.ts): tiles of the project, or placeholders. */
function ViewLayersSync({
  views,
  active,
  filters,
  list,
  project,
  localData,
}: {
  views: readonly ViewItem[] | null;
  /** A local view's features (local-views/store.ts), drawn as tiles made in a worker. */
  localData: (id: string) => Promise<Blob | null>;
  active: ActiveViews;
  filters: ViewFilters;
  list: ListStore;
  project: string | null;
}) {
  const map = useMap();
  const ids = useSyncExternalStore(active.subscribe, active.getSnapshot);
  const filtered = useSyncExternalStore(filters.subscribe, filters.getSnapshot);
  const listState = useSyncExternalStore(list.subscribe, list.getSnapshot);
  const layers = useRef<ViewLayers | null>(null);

  useEffect(() => {
    if (!map) return;
    const l = new ViewLayers(map, VIEW_PALETTE, connectLocalTiles(localData));
    layers.current = l;
    return () => {
      l.dispose();
      if (layers.current === l) layers.current = null;
    };
  }, [map, localData]);

  useEffect(() => {
    layers.current?.setTiles(project ? tileUrl(project) : null);
  }, [map, project]);

  useEffect(() => {
    // No list (loading, another caller): nothing of the previous one stays on the map.
    if (!views) {
      layers.current?.sync([]);
      return;
    }
    const activeSet = new Set(ids);
    const byId = new Map(views.map((v) => [v.id, v]));
    // Top-to-bottom as shown in ViewsPanel: temporary views first, then listState items,
    // then any remaining active views; reversed for MapLibre so top of panel draws on top.
    const topDown: ViewItem[] = [];
    const seen = new Set<string>();
    const push = (id: string) => {
      if (!activeSet.has(id) || seen.has(id)) return;
      const v = byId.get(id);
      if (!v) return;
      seen.add(id);
      topDown.push(v);
    };
    for (const v of views) if (v.temporary) push(v.id);
    for (const e of listState.state) if (e.type === 'item') push(e.id);
    for (const id of ids) push(id);
    layers.current?.sync(topDown.reverse());
  }, [map, views, ids, listState.state]);

  // A view switched off forgets its filters.
  useEffect(() => {
    filters.retain(new Set(ids));
  }, [filters, ids]);

  // Once a frame: a slider moves many times a frame (legacy debounced too).
  useEffect(() => {
    const frame = requestAnimationFrame(() => layers.current?.setFilters(filtered));
    return () => cancelAnimationFrame(frame);
  }, [map, filtered]);

  return null;
}
