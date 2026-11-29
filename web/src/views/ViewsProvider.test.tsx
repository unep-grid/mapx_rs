// SPDX-License-Identifier: GPL-3.0-or-later
// The views follow the current project and the caller (docs/views.md).
import { act, render, screen, waitFor } from '@testing-library/react';
import { useSyncExternalStore } from 'react';

import type { Session, SessionState } from '@/auth/session';
import { SessionContext } from '@/auth/session';
import { MapContext, type MaplibreMap } from '@/map/context';
import { ProjectsContext } from '@/projects/store';
import { project, projectStore } from '@/test/projects';

/** The one layer of a vector view without rules (map/vector-style.ts). */
const V1_LAYER = 'mx-view:V1:all:circle';
import { useViews } from './store';
import { ViewsProvider } from './ViewsProvider';
import { type LocalViewsDb, memoryLocalViews } from '@/local-views/db';

const row = (id: string) => ({
  id,
  type: 'vt',
  data: {
    title: { en: id },
    source: { layerInfo: { name: 'mx_src' } },
    geometry: { extent: { lng1: 0, lat1: 0, lng2: 10, lat2: 10 } },
  },
  readers: ['public'],
});

function Probe() {
  const { views, active, error } = useViews();
  const ids = useSyncExternalStore(active.subscribe, active.getSnapshot);
  return (
    <>
      <output data-testid="views">
        {views === null ? 'loading' : views.map((v) => v.id).join(',')}
      </output>
      <output data-testid="active">{ids.join(',')}</output>
      <output data-testid="error">{String(error)}</output>
      <button type="button" onClick={() => active.set('V1', true)}>
        on V1
      </button>
    </>
  );
}

/** Answers per project, resolved by hand. */
function deferredApi() {
  const calls: {
    id: string;
    resolve: (rows: unknown) => void;
    reject: (e: Error) => void;
    signal: AbortSignal;
  }[] = [];
  const loadProject = vi.fn(
    (id: string, signal: AbortSignal) =>
      new Promise<unknown>((resolve, reject) => {
        calls.push({ id, resolve, reject, signal });
      }),
  );
  return { calls, loadProject };
}

type Call = ReturnType<typeof deferredApi>['calls'][number];
function call(calls: Call[], i: number): Call {
  const c = calls[i];
  if (!c) throw new Error(`no call ${i}`);
  return c;
}

const text = (id: string) => screen.getByTestId(id).textContent;

/** A local view of project P kept in this browser. */
async function localDbWithP() {
  const db = memoryLocalViews();
  await db.put(
    {
      id: 'MX-GJ-LOCAL',
      project: 'P',
      title: 'dropped',
      data: {
        geometry: 'point',
        extent: [0, 0, 1, 1],
        attributes: [],
        count: 0,
        filename: 'dropped.geojson',
        addedAt: 1,
      },
    },
    new Blob(['{"type":"FeatureCollection","features":[]}']),
  );
  return db;
}

async function setup(localDb: LocalViewsDb | null = null) {
  const store = await projectStore([project('P'), project('Q')], 'http://app.test/?project=P');
  const api = deferredApi();
  render(
    <ProjectsContext value={store}>
      <ViewsProvider loadProject={api.loadProject} localDb={localDb}>
        <Probe />
      </ViewsProvider>
    </ProjectsContext>,
  );
  return { store, ...api };
}

describe('ViewsProvider with the API', () => {
  it('loads the views of the current project and reloads on a switch, clearing the map', async () => {
    const { store, calls } = await setup();
    expect(text('views')).toBe('loading');
    expect(calls.map((c) => c.id)).toEqual(['P']);
    await act(async () => call(calls, 0).resolve([row('V1'), row('V2')]));
    expect(text('views')).toBe('V1,V2');
    act(() => screen.getByRole('button', { name: 'on V1' }).click());
    expect(text('active')).toBe('V1');

    await act(() => store.switchTo('Q'));
    expect(text('views')).toBe('loading');
    expect(text('active')).toBe('');
    // Q shares V1: still off, a new project starts with an empty map.
    await act(async () => call(calls, 1).resolve([row('V1'), row('V3')]));
    expect(text('views')).toBe('V1,V3');
    expect(text('active')).toBe('');
  });

  it('reloads after a sign-in or sign-out, keeping the active views still readable', async () => {
    const { store, calls } = await setup();
    await act(async () => call(calls, 0).resolve([row('V1'), row('V2')]));
    act(() => screen.getByRole('button', { name: 'on V1' }).click());
    await act(() => store.refresh());
    expect(calls.map((c) => c.id)).toEqual(['P', 'P']);
    await act(async () => call(calls, 1).resolve([row('V1')]));
    expect(text('active')).toBe('V1');

    await act(() => store.refresh());
    await act(async () => call(calls, 2).resolve([row('V2')]));
    expect(text('views')).toBe('V2');
    expect(text('active')).toBe('');
  });

  it('ignores and aborts an answer for a project left meanwhile', async () => {
    const { store, calls } = await setup();
    await act(() => store.switchTo('Q'));
    expect(call(calls, 0).signal.aborted).toBe(true);
    await act(async () => call(calls, 1).resolve([row('Q1')]));
    await act(async () => call(calls, 0).resolve([row('P1')]));
    expect(text('views')).toBe('Q1');
  });

  it('lists the local views of the project first, and still after a failed load', async () => {
    const { store, calls } = await setup(await localDbWithP());
    await act(async () => call(calls, 0).resolve([row('V1')]));
    expect(text('views')).toBe('MX-GJ-LOCAL,V1');
    // Another project: not its local views.
    await act(() => store.switchTo('Q'));
    await act(async () => call(calls, 1).resolve([row('Q1')]));
    expect(text('views')).toBe('Q1');
    await act(() => store.switchTo('P'));
    await act(async () => call(calls, 2).reject(new Error('HTTP 500')));
    expect(text('views')).toBe('MX-GJ-LOCAL');
    expect(text('error')).toBe('true');
  });

  it('reports a failed load with an empty list', async () => {
    const { calls } = await setup();
    await act(async () => call(calls, 0).reject(new Error('HTTP 500')));
    expect(text('views')).toBe('');
    expect(text('error')).toBe('true');
  });

  it('lists nothing without a current project', async () => {
    const store = await projectStore([]);
    const api = deferredApi();
    render(
      <ProjectsContext value={store}>
        <ViewsProvider loadProject={api.loadProject}>
          <Probe />
        </ViewsProvider>
      </ProjectsContext>,
    );
    await waitFor(() => expect(text('views')).toBe(''));
    expect(api.loadProject).not.toHaveBeenCalled();
  });
});

/** A session whose state the test sets. */
function fakeSession(initial: SessionState) {
  let state = initial;
  const listeners = new Set<() => void>();
  const session = {
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getSnapshot: () => state,
  } as unknown as Session;
  return {
    session,
    set(next: SessionState) {
      state = next;
      for (const l of listeners) l();
    },
  };
}

function fakeMap() {
  const layers = new Set<string>();
  const sources = new Set<string>();
  return {
    layers,
    getStyle: () => ({}),
    addSource: (id: string) => sources.add(id),
    getSource: (id: string) => (sources.has(id) ? {} : undefined),
    removeSource: (id: string) => sources.delete(id),
    addLayer: (spec: { id: string }) => layers.add(spec.id),
    getLayer: (id: string) => (layers.has(id) ? {} : undefined),
    removeLayer: (id: string) => layers.delete(id),
    setPaintProperty: () => {},
    once: () => {},
    off: () => {},
  };
}

const USER = {
  status: 'signed_in',
  user: { id: 7, email: 'u@mapx.test', isRoot: false },
} as unknown as SessionState;

describe('ViewsProvider and the caller', () => {
  async function setupSigned(localDb: LocalViewsDb | null = null) {
    const store = await projectStore([project('P')], 'http://app.test/?project=P');
    const api = deferredApi();
    const s = fakeSession(USER);
    const map = fakeMap();
    render(
      <SessionContext value={s.session}>
        <ProjectsContext value={store}>
          <MapContext value={map as unknown as MaplibreMap}>
            <ViewsProvider loadProject={api.loadProject} localDb={localDb}>
              <Probe />
            </ViewsProvider>
          </MapContext>
        </ProjectsContext>
      </SessionContext>,
    );
    await act(async () => call(api.calls, 0).resolve([row('V1'), row('SECRET')]));
    act(() => screen.getByRole('button', { name: 'on V1' }).click());
    expect(map.layers.has(V1_LAYER)).toBe(true);
    return { store, s, map, ...api };
  }

  it('hides the list and its layers at once on sign-out, and drops the late answer of the previous caller', async () => {
    const { store, s, map, calls } = await setupSigned();
    act(() => s.set({ status: 'signed_out' }));
    expect(text('views')).toBe('loading');
    expect(map.layers.has(V1_LAYER)).toBe(false);
    await act(() => store.refresh());
    // The caller changed before the project reloaded: one request per caller and project.
    const last = calls.at(-1);
    if (!last) throw new Error('no call');
    await act(async () => last.resolve([row('V1')]));
    expect(text('views')).toBe('V1');
    expect(map.layers.has(V1_LAYER)).toBe(true);
    for (const c of calls.slice(0, -1))
      await act(async () => c.resolve([row('V1'), row('SECRET')]));
    expect(text('views')).toBe('V1');
  });

  it('shows no list of the previous caller when the project store then fails', async () => {
    const { store, s } = await setupSigned();
    vi.mocked(store.api.get).mockRejectedValue(new Error('HTTP 500'));
    act(() => s.set({ status: 'signed_out' }));
    await act(() => store.refresh());
    expect(store.getSnapshot().status).toBe('error');
    expect(text('views')).toBe('');
    expect(text('error')).toBe('true');
  });

  it('never shows local views with the failed list of another caller', async () => {
    const { store, s } = await setupSigned(await localDbWithP());
    expect(text('views')).toBe('MX-GJ-LOCAL,V1,SECRET');
    vi.mocked(store.api.get).mockRejectedValue(new Error('HTTP 500'));
    act(() => s.set({ status: 'signed_out' }));
    await act(() => store.refresh());
    expect(text('views')).toBe('');
  });

  it("keeps the local views with the list kept when the same caller's project store fails", async () => {
    const { store } = await setupSigned(await localDbWithP());
    vi.mocked(store.api.get).mockRejectedValue(new Error('HTTP 500'));
    await act(() => store.refresh());
    expect(store.getSnapshot().status).toBe('error');
    expect(text('views')).toBe('MX-GJ-LOCAL,V1,SECRET');
  });

  it('loads even when the session never answered', async () => {
    const store = await projectStore([project('P')], 'http://app.test/?project=P');
    const api = deferredApi();
    const s = fakeSession({ status: 'unknown' });
    render(
      <SessionContext value={s.session}>
        <ProjectsContext value={store}>
          <ViewsProvider loadProject={api.loadProject}>
            <Probe />
          </ViewsProvider>
        </ProjectsContext>
      </SessionContext>,
    );
    await act(async () => call(api.calls, 0).resolve([row('V1')]));
    expect(text('views')).toBe('V1');
  });
});
