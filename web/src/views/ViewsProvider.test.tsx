// SPDX-License-Identifier: GPL-3.0-or-later
// The views follow the current project and the caller (docs/views.md).
import { act, render, screen, waitFor } from '@testing-library/react';
import { useSyncExternalStore } from 'react';

import { ProjectsContext } from '@/projects/store';
import { project, projectStore } from '@/test/projects';

import { useViews } from './store';
import { ViewsProvider } from './ViewsProvider';

const row = (id: string) => ({ id, type: 'vt', data: { title: { en: id } }, readers: ['public'] });

function Probe() {
  const { views, active, error } = useViews();
  const ids = useSyncExternalStore(active.subscribe, active.getSnapshot);
  return (
    <>
      <output data-testid="views">{views === null ? 'loading' : views.map((v) => v.id).join(',')}</output>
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
  const calls: { id: string; resolve: (rows: unknown) => void; reject: (e: Error) => void; signal: AbortSignal }[] = [];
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

async function setup() {
  const store = await projectStore([project('P'), project('Q')], 'http://app.test/?project=P');
  const api = deferredApi();
  render(
    <ProjectsContext value={store}>
      <ViewsProvider loadProject={api.loadProject}>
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
