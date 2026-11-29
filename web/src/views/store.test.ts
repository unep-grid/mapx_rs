// SPDX-License-Identifier: GPL-3.0-or-later
import { fetchProjectViews, saveViewsState, viewsFixture, viewsOpenParam } from './source';
import { createActiveViews, createOpenWindows, createTemporaryViews } from './store';
import type { ViewItem } from './types';

describe('createActiveViews', () => {
  it('keeps active ids in activation order and notifies on change only', () => {
    const store = createActiveViews();
    const listener = vi.fn();
    const off = store.subscribe(listener);
    store.toggle('a');
    store.set('b', true);
    const snap = store.getSnapshot();
    expect(snap).toEqual(['a', 'b']);
    store.set('b', true);
    expect(store.getSnapshot()).toBe(snap);
    expect(listener).toHaveBeenCalledTimes(2);
    store.toggle('a');
    expect(store.getSnapshot()).toEqual(['b']);
    off();
    store.toggle('c');
    expect(listener).toHaveBeenCalledTimes(3);
  });
});

describe('retain', () => {
  it('keeps the active ids still listed, in order, and notifies only on change', () => {
    const store = createActiveViews(['a', 'b', 'c']);
    const listener = vi.fn();
    store.subscribe(listener);
    store.retain(new Set(['c', 'a', 'z']));
    expect(store.getSnapshot()).toEqual(['a', 'c']);
    store.retain(new Set(['a', 'c']));
    expect(listener).toHaveBeenCalledTimes(1);
    store.retain(new Set());
    expect(store.getSnapshot()).toEqual([]);
  });
});

describe('viewsFixture', () => {
  it('reads ?views=fixture or ?views=N in development only, within bounds', () => {
    expect(viewsFixture('?views=fixture', true)).toEqual({ size: null });
    expect(viewsFixture('?views=1000', true)).toEqual({ size: 1000 });
    expect(viewsFixture('?a=1&views=50', true)).toEqual({ size: 50 });
    expect(viewsFixture('?views=20000', true)).toEqual({ size: 10000 });
    // The API otherwise.
    expect(viewsFixture('?views=1000', false)).toBeNull();
    expect(viewsFixture('?views=fixture', false)).toBeNull();
    expect(viewsFixture('', true)).toBeNull();
    for (const bad of ['abc', '0', '1e9']) expect(viewsFixture(`?views=${bad}`, true)).toBeNull();
  });
});

describe('viewsOpenParam', () => {
  it('reads the views of a direct link, ids only', () => {
    expect(viewsOpenParam('?project=P&viewsOpen=MX-A,MX-B,MX-A,bad%20id')).toEqual([
      'MX-A',
      'MX-B',
    ]);
    expect(viewsOpenParam('?project=P')).toEqual([]);
  });
});

describe('saveViewsState', () => {
  it('puts the list state of a project, with the session cookie, and says whether it was saved', async () => {
    const fetchFn = vi.fn(async () => new Response('{}', { status: 200 }));
    const state = [{ id: 'V1', type: 'item' as const, group: 'root' }];
    await expect(saveViewsState('MX-A/B', state, fetchFn)).resolves.toBe(true);
    expect(fetchFn).toHaveBeenCalledWith('/api/projects/MX-A%2FB/views-state', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ state }),
    });
    await expect(
      saveViewsState(
        'P',
        state,
        vi.fn(async () => new Response('', { status: 403 })),
      ),
    ).resolves.toBe(false);
  });
});

describe('fetchProjectViews', () => {
  it('asks the API for the project views, with the session cookie, and returns the untrusted body (views and list state)', async () => {
    const fetchFn = vi.fn(
      async () => new Response(JSON.stringify({ views: [{ id: 'V1' }] }), { status: 200 }),
    );
    const signal = new AbortController().signal;
    await expect(fetchProjectViews('MX-A/B', signal, fetchFn)).resolves.toEqual({
      views: [{ id: 'V1' }],
    });
    expect(fetchFn).toHaveBeenCalledWith('/api/projects/MX-A%2FB/views', {
      credentials: 'same-origin',
      signal,
    });
  });

  it('rejects on an error answer', async () => {
    const fetchFn = vi.fn(async () => new Response('{}', { status: 500 }));
    await expect(fetchProjectViews('P', new AbortController().signal, fetchFn)).rejects.toThrow(
      'HTTP 500',
    );
  });
});

describe('createTemporaryViews', () => {
  const v = (id: string) => ({ id }) as ViewItem;
  it('adds views once to the project shown, removes them, drops them with another project', () => {
    const tmp = createTemporaryViews();
    let calls = 0;
    tmp.subscribe(() => calls++);
    tmp.setProject('P');
    expect(tmp.add('P', v('A'))).toBe(true);
    tmp.add('P', v('A'));
    tmp.add('P', v('B'));
    expect(tmp.getSnapshot().map((x) => x.id)).toEqual(['B', 'A']);
    tmp.remove('A');
    expect(tmp.getSnapshot().map((x) => x.id)).toEqual(['B']);
    // The same project again (a reload): kept.
    tmp.setProject('P');
    expect(tmp.getSnapshot().map((x) => x.id)).toEqual(['B']);
    tmp.setProject('R');
    expect(tmp.getSnapshot()).toEqual([]);
    // An answer for a project no longer shown: not added.
    expect(tmp.add('P', v('C'))).toBe(false);
    expect(tmp.getSnapshot()).toEqual([]);
    expect(calls).toBe(4);
  });
});

describe('createOpenWindows', () => {
  it('keeps several windows, and asks an open one for the focus when opened again', () => {
    const w = createOpenWindows();
    const seen: number[] = [];
    w.subscribe(() => seen.push(w.getSnapshot().length));
    w.open('A');
    w.open('B');
    expect(w.getSnapshot()).toEqual([
      { key: 'A', request: 0 },
      { key: 'B', request: 0 },
    ]);
    w.open('A');
    expect(w.getSnapshot()).toEqual([
      { key: 'A', request: 1 },
      { key: 'B', request: 0 },
    ]);
    w.close('A');
    w.close('nope');
    expect(w.getSnapshot().map((x) => x.key)).toEqual(['B']);
    w.closeAll();
    w.closeAll();
    expect(w.getSnapshot()).toEqual([]);
    // No change, no notice.
    expect(seen).toEqual([1, 2, 2, 1, 0]);
  });
});
